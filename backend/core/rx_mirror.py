"""Bounded prescription-to-regimen compiler for HILAL Rx.

The compiler may interpret text and rank product identities. It cannot create
clinical constraints, invent a frequency, or place a medicine into the solver
before an explicit user confirmation.
"""

from __future__ import annotations

import copy
import re
from datetime import datetime, timezone
from typing import Any

from .nhs_catalog import NhsDmdCache
from .profiles import Profile


class MirrorRefused(ValueError):
    """Raised when a manifest cannot safely cross the confirmation gate."""


_FREQUENCIES = (
    (4, (r"\bfour times (?:(?:a|per) day|daily)\b", r"\bqds\b", r"\bqid\b", r"\bevery 6 hours?\b")),
    (3, (r"\bthree times (?:(?:a|per) day|daily)\b", r"\btds\b", r"\btid\b", r"\bq8h\b", r"\bevery 8 hours?\b")),
    (2, (r"\btwice (?:(?:a|per) day|daily)\b", r"\bbd\b", r"\bbid\b", r"\bevery 12 hours?\b")),
    (1, (r"\bonce (?:a|per) day\b", r"\bod\b", r"\bqd\b", r"\bdaily\b")),
)

_FORMS = (
    "prolonged-release tablet",
    "gastro-resistant capsule",
    "film-coated tablet",
    "capsule",
    "tablet",
    "liquid",
    "suspension",
    "cream",
    "injection",
)


def _normalise(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()


def _field(value: Any, confidence: float, line_number: int) -> dict:
    return {
        "value": value,
        "confidence": round(confidence, 2),
        "source_locator": f"line {line_number}",
    }


def _frequency(text: str) -> tuple[int | None, float]:
    for value, patterns in _FREQUENCIES:
        if any(re.search(pattern, text, re.I) for pattern in patterns):
            return value, 0.99
    match = re.search(r"\b([1-4])\s*(?:x|times)\s*(?:a|per)?\s*day\b", text, re.I)
    if match:
        return int(match.group(1)), 0.96
    return None, 0.0


def _strength(text: str) -> tuple[str | None, float]:
    match = re.search(r"\b\d+(?:\.\d+)?\s*(?:micrograms?|mcg|mg|g|ml)\b", text, re.I)
    if not match:
        return None, 0.0
    return re.sub(r"\s+", " ", match.group(0)).strip(), 0.99


def _form(text: str) -> tuple[str | None, float]:
    normalised = _normalise(text)
    for form in _FORMS:
        if _normalise(form) in normalised:
            return form, 0.96
    return None, 0.0


def _food_instruction(text: str) -> tuple[str | None, float]:
    if re.search(r"\b(?:with|during|after) (?:a )?(?:meal|food)\b", text, re.I):
        return "with_food", 0.96
    if re.search(r"\b(?:empty stomach|before food|before a meal)\b", text, re.I):
        return "empty_stomach", 0.96
    return None, 0.0


def _names(medicine: dict) -> list[str]:
    return [
        medicine.get("generic_name", ""),
        medicine.get("display_name", ""),
        medicine.get("id", ""),
        *medicine.get("brand_names", []),
        *medicine.get("aliases", []),
    ]


def _curated_candidates(
    text: str,
    medicines: dict[str, dict],
    profiles: dict[str, Profile],
) -> list[dict]:
    normalised = _normalise(text)
    tokens = set(normalised.split())
    strength, _ = _strength(text)
    form, _ = _form(text)
    ranked: list[tuple[float, str, dict]] = []

    for medicine in medicines.values():
        aliases = [_normalise(name) for name in _names(medicine) if name]
        generic = _normalise(medicine.get("generic_name", ""))
        generic_tokens = [token for token in generic.split() if len(token) >= 4]
        name_match = any(alias and alias in normalised for alias in aliases)
        token_match = bool(generic_tokens and generic_tokens[0] in tokens)
        if not name_match and not token_match:
            continue

        score = 0.78 if name_match else 0.68
        display = _normalise(medicine.get("display_name", ""))
        if strength and _normalise(strength) in display:
            score += 0.14
        if form and _normalise(form) in display:
            score += 0.05
        solver_profile_id = medicine.get("solver_profile_id")
        profile = profiles.get(solver_profile_id) if solver_profile_id else None
        candidate = {
            "catalogue_id": medicine["id"],
            "display_name": medicine["display_name"],
            "catalogue_source": "CURATED_SMPC",
            "match_confidence": round(min(score, 0.99), 2),
            "solver_profile_id": solver_profile_id,
            "solver_eligible": bool(profile and profile.solver_eligible),
            "profile_doses_per_day": profile.doses_per_day if profile else None,
            "verification_status": (
                profile.status.value if profile else medicine.get("verification_status")
            ),
        }
        ranked.append((score, medicine["id"], candidate))

    ranked.sort(key=lambda item: (-item[0], item[1]))
    return [candidate for _, _, candidate in ranked[:3]]


def _nhs_candidates(text: str, cache: NhsDmdCache | None) -> list[dict]:
    if cache is None or not cache.status().get("ready"):
        return []
    rows = cache.search(text, limit=3)
    return [
        {
            "catalogue_id": f"nhs-dmd:{row['dmd_id']}",
            "display_name": row["name"],
            "catalogue_source": "NHS_DMD",
            "match_confidence": 0.72,
            "solver_profile_id": None,
            "solver_eligible": False,
            "profile_doses_per_day": None,
            "verification_status": "IDENTITY_ONLY",
        }
        for row in rows
    ]


def compile_regimen(
    source_text: str,
    medicines: dict[str, dict],
    profiles: dict[str, Profile],
    *,
    source_type: str = "typed_text",
    nhs_cache: NhsDmdCache | None = None,
) -> dict:
    """Compile source text into an auditable manifest that still requires confirmation."""

    text = source_text.strip()
    if not text:
        raise MirrorRefused("prescription text is required")
    if len(text) > 5000:
        raise MirrorRefused("prescription text exceeds the 5000 character demo limit")
    if "\x00" in text:
        raise MirrorRefused("prescription text contains an invalid null character")

    raw_lines = [part.strip() for part in re.split(r"[\r\n;]+", text) if part.strip()]
    compiled: list[dict] = []

    for source_line_number, raw in enumerate(raw_lines, start=1):
        frequency, frequency_confidence = _frequency(raw)
        strength, strength_confidence = _strength(raw)
        form, form_confidence = _form(raw)
        food, food_confidence = _food_instruction(raw)
        curated = _curated_candidates(raw, medicines, profiles)
        candidates = curated or _nhs_candidates(raw, nhs_cache)

        if not candidates and not strength and frequency is None:
            continue

        top = candidates[0] if candidates else None
        issues: list[dict] = []
        if top is None:
            issues.append(
                {
                    "code": "PRODUCT_NOT_IDENTIFIED",
                    "question": f"What is the exact medicine and product on line {source_line_number}?",
                }
            )
        if frequency is None:
            issues.append(
                {
                    "code": "FREQUENCY_MISSING",
                    "question": f"What frequency is written for line {source_line_number}?",
                }
            )
        if top and not top.get("solver_eligible"):
            issues.append(
                {
                    "code": "SOLVER_PROFILE_REQUIRED",
                    "question": "This product is available for reference only; a source-reviewed timing profile is required before scheduling.",
                }
            )
        if (
            top
            and frequency is not None
            and top.get("profile_doses_per_day") is not None
            and frequency != top["profile_doses_per_day"]
        ):
            issues.append(
                {
                    "code": "REGIMEN_PROFILE_MISMATCH",
                    "question": (
                        f"The prescription says {frequency} time(s) daily, while the available "
                        f"solver profile represents {top['profile_doses_per_day']}. A matching "
                        "prescriber-authorised profile is required."
                    ),
                }
            )

        medicine_value = top["display_name"] if top else None
        compiled.append(
            {
                "line_index": len(compiled),
                "raw_text": raw,
                "source_locator": f"line {source_line_number}",
                "fields": {
                    "medicine": _field(
                        medicine_value,
                        top["match_confidence"] if top else 0.0,
                        source_line_number,
                    ),
                    "strength": _field(strength, strength_confidence, source_line_number),
                    "form": _field(form, form_confidence, source_line_number),
                    "route": _field(None, 0.0, source_line_number),
                    "prescribed_frequency_per_day": _field(
                        frequency, frequency_confidence, source_line_number
                    ),
                    "food_instruction": _field(food, food_confidence, source_line_number),
                },
                "candidates": candidates,
                "proposed_match": top,
                "issues": issues,
                "user_confirmed": False,
                "confirmed_catalogue_id": None,
                "solver_profile_id": None,
            }
        )

    if not compiled:
        raise MirrorRefused("no medicine-like lines were found; HILAL will not guess")

    clarifications = [issue for line in compiled for issue in line["issues"]]
    return {
        "status": "NEEDS_CLARIFICATION" if clarifications else "AWAITING_CONFIRMATION",
        "source_type": source_type,
        "agent_mode": "BOUNDED_RULE_COMPILER",
        "lines": compiled,
        "clarifications": clarifications,
        "medication_ids": [],
        "ready_for_solver": False,
        "notice": (
            "Automated interpretation is not a prescription. Every line must be confirmed, "
            "and only an existing solver-eligible profile may cross the gate."
        ),
    }


def confirm_manifest(
    manifest: dict,
    confirmations: list[dict],
    profiles: dict[str, Profile],
) -> dict:
    """Cross the explicit confirmation gate without changing the source regimen."""

    if manifest.get("status") == "CONFIRMED":
        raise MirrorRefused("manifest has already been confirmed")
    by_line = {item.get("line_index"): item for item in confirmations}
    if len(by_line) != len(manifest.get("lines", [])):
        raise MirrorRefused("every medicine line requires one confirmation")

    confirmed = copy.deepcopy(manifest)
    medication_ids: list[str] = []
    for line in confirmed["lines"]:
        answer = by_line.get(line["line_index"])
        if answer is None:
            raise MirrorRefused(f"line {line['line_index']} is not confirmed")
        candidate_id = str(answer.get("catalogue_id", "")).strip()
        candidate = next(
            (item for item in line["candidates"] if item["catalogue_id"] == candidate_id),
            None,
        )
        if candidate is None:
            raise MirrorRefused("confirmation must select a candidate returned by HILAL")
        profile_id = candidate.get("solver_profile_id")
        profile = profiles.get(profile_id) if profile_id else None
        if not profile or not profile.solver_eligible:
            raise MirrorRefused("selected product has no solver-eligible timing profile")

        extracted_frequency = line["fields"]["prescribed_frequency_per_day"]["value"]
        confirmed_frequency = answer.get("prescribed_frequency_per_day")
        if confirmed_frequency is None:
            confirmed_frequency = extracted_frequency
        try:
            confirmed_frequency = int(confirmed_frequency)
        except (TypeError, ValueError) as exc:
            raise MirrorRefused("a confirmed prescription frequency is required") from exc
        if extracted_frequency is not None and confirmed_frequency != extracted_frequency:
            raise MirrorRefused(
                "confirmation cannot silently change an explicitly extracted frequency"
            )
        if confirmed_frequency != profile.doses_per_day:
            raise MirrorRefused(
                "confirmed frequency does not match the available solver profile"
            )

        line["fields"]["prescribed_frequency_per_day"]["value"] = confirmed_frequency
        line["user_confirmed"] = True
        line["confirmed_catalogue_id"] = candidate_id
        line["solver_profile_id"] = profile.id
        line["issues"] = []
        medication_ids.append(profile.id)

    confirmed["status"] = "CONFIRMED"
    confirmed["clarifications"] = []
    confirmed["medication_ids"] = medication_ids
    confirmed["ready_for_solver"] = True
    confirmed["confirmed_at"] = datetime.now(timezone.utc).isoformat()
    return confirmed
