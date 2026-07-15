"""Schedule-bound multilingual teach-back comparison."""

from __future__ import annotations

import re
import secrets
from dataclasses import asdict
from datetime import date as Date

from .adhan import Calibration, day_window
from .profiles import FoodState, Profile
from .solve import STANDING_ADVISORY, solve


ALIASES = {
    "metformin": ("metformin", "ميتفورمين"),
    "atorvastatin": ("atorvastatin", "أتورفاستاتين"),
    "cefalexin": ("cefalexin", "cephalexin", "سيفالكسين", "سيفاليكسين"),
    "gliclazide": ("gliclazide", "جليكلازيد"),
}
IFTAR_WORDS = ("iftar", "maghrib", "إفطار", "الافطار", "الإفطار", "المغرب")
SUHOOR_WORDS = ("suhoor", "sahur", "fajr", "سحور", "السحور", "الفجر")
BEDTIME_WORDS = ("bedtime", "before bed", "sleep", "النوم")
DOUBLE_WORDS = ("double", "two together", "2 together", "جرعتين", "مضاعف")


def _anchor(t: int, eating_window: int) -> str:
    if t <= 45:
        return "IFTAR"
    if t >= eating_window - 45:
        return "SUHOOR"
    return "BETWEEN_MEALS"


def create_session(
    profiles: list[Profile],
    calibration: Calibration,
    date: Date,
    *,
    demo_mode: bool = False,
) -> dict:
    dw = day_window(calibration, date)
    result = solve(profiles, dw.window, demo_mode=demo_mode)
    if not result.feasible:
        raise ValueError("teach-back requires a feasible schedule")
    targets = []
    for profile in profiles:
        doses = [dose for dose in result.schedule if dose.profile_id == profile.id]
        targets.append(
            {
                "profile_id": profile.id,
                "medicine": profile.name_en,
                "administrations_per_day": profile.doses_per_day,
                "food_rule": profile.food_state.value,
                "administrations": [
                    {
                        "dose_index": dose.index,
                        "time": dose.wall,
                        "anchor": _anchor(dose.t, dw.window.eating_window_min),
                    }
                    for dose in doses
                ],
            }
        )
    return {
        "session_id": secrets.token_urlsafe(10),
        "status": "AWAITING_RESPONSE",
        "date": date.isoformat(),
        "targets": targets,
        "prompt_en": (
            "In your own words, tell me when you will take each medicine and whether it must be taken with food."
        ),
        "prompt_ar": "بكلماتك، أخبرني متى ستأخذ كل دواء وما إذا كان يجب تناوله مع الطعام.",
        "advisory": STANDING_ADVISORY,
        "notice": "HILAL is checking understanding of an existing schedule; it is not creating clinical instructions.",
    }


def _clauses(text: str) -> list[str]:
    return [part.strip() for part in re.split(r"[\n.;؛]+", text) if part.strip()]


def _profile_clause(text: str, profile_id: str) -> str:
    generic = profile_id.split("_")[0]
    aliases = ALIASES.get(generic, (generic,))
    return " ".join(
        clause for clause in _clauses(text) if any(alias.casefold() in clause.casefold() for alias in aliases)
    )


def _frequency(text: str) -> int | None:
    folded = text.casefold()
    mapping = (
        (3, ("three times", "3 times", "thrice", "ثلاث مرات")),
        (2, ("twice", "two times", "2 times", "مرتين")),
        (1, ("once", "one time", "1 time", "مرة واحدة")),
    )
    return next((value for value, words in mapping if any(word in folded for word in words)), None)


def evaluate_response(session: dict, response: str) -> dict:
    source = response.strip()
    if not source:
        raise ValueError("teach-back response is required")
    if len(source) > 4000:
        raise ValueError("teach-back response exceeds the 4000 character limit")
    folded = source.casefold()
    unsafe = next((word for word in DOUBLE_WORDS if word in folded), None)
    checks = []
    earned = 0
    possible = 0
    for target in session["targets"]:
        clause = _profile_clause(source, target["profile_id"])
        issues = []
        possible += 3
        if not clause:
            issues.append("MEDICINE_NOT_MENTIONED")
        else:
            earned += 1
            stated_frequency = _frequency(clause)
            if stated_frequency == target["administrations_per_day"]:
                earned += 1
            else:
                issues.append("FREQUENCY_MISMATCH")
            expected_anchors = {item["anchor"] for item in target["administrations"]}
            stated_anchors = set()
            clause_folded = clause.casefold()
            if any(word in clause_folded for word in IFTAR_WORDS):
                stated_anchors.add("IFTAR")
            if any(word in clause_folded for word in SUHOOR_WORDS):
                stated_anchors.add("SUHOOR")
            if any(word in clause_folded for word in BEDTIME_WORDS):
                stated_anchors.add("BEDTIME")
            anchors_match = expected_anchors.issubset(stated_anchors) and "BEDTIME" not in stated_anchors
            if anchors_match:
                earned += 1
            else:
                issues.append("TIMING_MISMATCH")
        checks.append(
            {
                "profile_id": target["profile_id"],
                "medicine": target["medicine"],
                "understood": not issues,
                "issues": issues,
                "expected_administrations": target["administrations"],
            }
        )

    score = round(100 * earned / possible) if possible else 0
    if unsafe:
        status = "PHARMACIST_REVIEW_REQUIRED"
    elif all(item["understood"] for item in checks):
        status = "UNDERSTOOD"
    else:
        status = "RETRY_REQUIRED"
    passport = None
    if status == "UNDERSTOOD":
        passport = {
            "passport_id": secrets.token_urlsafe(8),
            "status": "TEACH_BACK_COMPLETED",
            "score": score,
            "schedule_session_id": session["session_id"],
        }
    return {
        "status": status,
        "score": score,
        "checks": checks,
        "unsafe_phrase_detected": unsafe,
        "passport": passport,
        "retry_prompt_en": None if status == "UNDERSTOOD" else "Please explain the highlighted medicine timings again.",
        "retry_prompt_ar": None if status == "UNDERSTOOD" else "يرجى شرح مواعيد الأدوية المحددة مرة أخرى.",
        "advisory": STANDING_ADVISORY,
        "notice": "This score measures agreement with the displayed schedule, not medical competence or consent.",
    }
