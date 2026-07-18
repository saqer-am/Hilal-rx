"""
HILAL Rx - core/profiles.py

The drug constraint database and the verification gate.

THE ONE RULE IN THIS FILE:
    The solver acts only on label-derived constraints with named provenance.
    The patient's prescribed regimen is trusted input; HILAL never invents it.

Statuses
--------
VERIFIED         A pharmacist has signed off the rule against a named source.
SOURCE_REVIEWED  Label facts were checked against an exact-product SmPC.
                 These may solve, but are not pharmacist-countersigned.
PRESCRIPTION_RECORDED  Structured timing facts were explicitly copied from a
                 current prescription or dispensing label and patient-confirmed.
PHARMACIST_VERIFY  Unsourced or incomplete placeholders. MUST NOT SOLVE.
DEMO_SYNTHETIC   Illustrative values for the hackathon demo. Solves ONLY in
                 demo mode, and every output is stamped as unverified.

CODEX: do not invent clinical values. Scaffold with PHARMACIST_VERIFY and stop.
Saqer sources and verifies every rule. That database is the moat.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path

PROFILE_DIR = Path(__file__).resolve().parent.parent / "data" / "profiles"


class Status(str, Enum):
    VERIFIED = "VERIFIED"
    SOURCE_REVIEWED = "SOURCE_REVIEWED"
    PRESCRIPTION_RECORDED = "PRESCRIPTION_RECORDED"
    PHARMACIST_VERIFY = "PHARMACIST_VERIFY"
    DEMO_SYNTHETIC = "DEMO_SYNTHETIC"


class FoodState(str, Enum):
    WITH_FOOD = "with_food"
    EMPTY_STOMACH = "empty_stomach"
    ANY = "any"


class UnverifiedProfileError(RuntimeError):
    """Raised when the solver is asked to act on an unverified rule."""


@dataclass
class Spacing:
    with_tag: str
    min_separation_h: float


@dataclass
class Profile:
    id: str
    name_en: str
    name_ar: str
    route: str                       # "oral" | "topical" | "injection" | ...
    doses_per_day: int

    # interval constraints (minutes)
    min_interval_min: int | None = None
    max_interval_min: int | None = None

    # food constraints
    food_state: FoodState = FoodState.ANY
    min_gap_after_food_min: int = 0    # empty_stomach: wait this long AFTER a meal
    min_gap_before_food_min: int = 0   # empty_stomach: finish this long BEFORE a meal

    # anchoring
    forced_anchor: str | None = None   # "iftar" | "suhoor" -> must sit at that meal
    preferred_window: str | None = None  # "early" | "late" -> soft objective only

    # risk
    fasting_hazard: str | None = None  # e.g. "hypoglycaemia" -> forces escalation
    tags: list[str] = field(default_factory=list)
    spacing_conflicts: list[Spacing] = field(default_factory=list)

    # provenance - MANDATORY
    status: Status = Status.PHARMACIST_VERIFY
    source_document: str = ""
    source_section: str = ""
    rule_version: str = "0.0"
    source_reviewed_by: str | None = None
    source_reviewed_at: str | None = None
    source_review_note: str = ""
    verified_by: str | None = None
    verified_at: str | None = None
    prescription_recorded_by: str | None = None
    prescription_recorded_at: str | None = None

    def __post_init__(self) -> None:
        signed = bool(self.verified_by and self.verified_at)
        if self.status is Status.VERIFIED and not signed:
            raise ValueError(
                f"{self.id}: VERIFIED requires verified_by and verified_at"
            )
        if self.status is not Status.VERIFIED and (
            self.verified_by is not None or self.verified_at is not None
        ):
            raise ValueError(
                f"{self.id}: verifier fields require status=VERIFIED"
            )
        if self.status is Status.SOURCE_REVIEWED:
            provenance = (
                self.source_document,
                self.source_section,
                self.source_reviewed_by,
                self.source_reviewed_at,
            )
            if not all(value and str(value).strip() for value in provenance):
                raise ValueError(
                    f"{self.id}: SOURCE_REVIEWED requires document, section, "
                    "reviewer, and review date"
                )
            if any("TODO" in str(value).upper() for value in provenance):
                raise ValueError(
                    f"{self.id}: SOURCE_REVIEWED provenance cannot contain TODO"
                )
        if self.status is Status.PRESCRIPTION_RECORDED:
            provenance = (
                self.source_document,
                self.prescription_recorded_by,
                self.prescription_recorded_at,
            )
            if not all(value and str(value).strip() for value in provenance):
                raise ValueError(
                    f"{self.id}: PRESCRIPTION_RECORDED requires a source, "
                    "recorder, and recorded date"
                )

    @property
    def is_oral(self) -> bool:
        return self.route == "oral"

    @property
    def escalates(self) -> bool:
        return self.fasting_hazard is not None or "narrow_therapeutic_index" in self.tags

    @property
    def solver_eligible(self) -> bool:
        return self.status in {
            Status.VERIFIED,
            Status.SOURCE_REVIEWED,
            Status.PRESCRIPTION_RECORDED,
        }

    @property
    def provenance_note(self) -> str:
        regimen = (
            "The dose frequency is prescriber-authorised input; HILAL does "
            "not infer or change it."
        )
        if self.status is Status.VERIFIED:
            return (
                "Label-derived timing constraints are pharmacist-verified. "
                + regimen
            )
        if self.status is Status.SOURCE_REVIEWED:
            return (
                "Label-derived timing constraints were source-reviewed "
                "against the named exact-product SmPC; they are not "
                "pharmacist-countersigned. "
                + regimen
            )
        if self.status is Status.PRESCRIPTION_RECORDED:
            inherited = (
                " Remaining exact-product timing constraints retain their "
                "named source-review provenance."
                if self.source_reviewed_by
                else ""
            )
            return (
                "The frequency and any entered timing constraints were copied "
                "from the current prescription or dispensing label and "
                "confirmed by the patient. HILAL did not infer them and has "
                "not independently verified the patient entry."
                + inherited
                + " "
                + regimen
            )
        if self.status is Status.DEMO_SYNTHETIC:
            return "Synthetic demonstration constraints. " + regimen
        return "Label-derived constraints are incomplete and solver-blocked. " + regimen


def _parse(raw: dict) -> Profile:
    raw = dict(raw)
    raw["food_state"] = FoodState(raw.get("food_state", "any"))
    raw["status"] = Status(raw.get("status", "PHARMACIST_VERIFY"))
    raw["spacing_conflicts"] = [Spacing(**s) for s in raw.get("spacing_conflicts", [])]
    known = Profile.__dataclass_fields__.keys()
    return Profile(**{k: v for k, v in raw.items() if k in known})


def load_profiles(directory: Path | None = None) -> dict[str, Profile]:
    directory = directory or PROFILE_DIR
    out: dict[str, Profile] = {}
    for p in sorted(directory.glob("*.json")):
        prof = _parse(json.loads(p.read_text(encoding="utf-8")))
        out[prof.id] = prof
    return out


def gate(profiles: list[Profile], *, demo_mode: bool = False) -> None:
    """
    THE GATE. Enforced server-side, before any solve.

    Production: VERIFIED, SOURCE_REVIEWED, and explicitly patient-confirmed
                PRESCRIPTION_RECORDED profiles may solve.
    Demo mode:  DEMO_SYNTHETIC additionally permitted, output must be stamped.
    PHARMACIST_VERIFY never solves, in any mode.
    """
    allowed = {
        Status.VERIFIED,
        Status.SOURCE_REVIEWED,
        Status.PRESCRIPTION_RECORDED,
    }
    if demo_mode:
        allowed.add(Status.DEMO_SYNTHETIC)

    blocked = [p for p in profiles if p.status not in allowed]
    if blocked:
        raise UnverifiedProfileError(
            "Solver refused: label constraints lack eligible provenance.\n"
            + "\n".join(f"  - {p.id}: status={p.status.value}" for p in blocked)
            + "\n\nSource review is required. HILAL does not act on unsourced rules."
        )


def demo_stamp(profiles: list[Profile]) -> str | None:
    if any(p.status is Status.DEMO_SYNTHETIC for p in profiles):
        return (
            "DEMONSTRATION ONLY - synthetic constraint values, not clinically "
            "verified. Not for patient use."
        )
    return None
