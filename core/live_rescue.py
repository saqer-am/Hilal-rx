"""Real-time recovery after a patient reports a timing deviation."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import date as Date

from .adhan import Calibration, day_window
from .profiles import Profile
from .solve import STANDING_ADVISORY, solve, solve_with_fixed_doses
from .window import hhmm_to_min


CLINICAL_EVENT_WORDS = {
    "vomit": "vomiting after an administration",
    "vomited": "vomiting after an administration",
    "sick": "illness affecting an administration",
    "double": "possible double-administration intent",
    "overdose": "possible overdose",
    "allergic": "possible allergic reaction",
}


@dataclass(frozen=True)
class RescueEvent:
    kind: str
    profile_id: str | None
    dose_index: int
    delay_min: int | None = None
    actual_time: str | None = None
    current_offset_min: int | None = None
    clinical_reason: str | None = None


def _profile_mentioned(text: str, profiles: list[Profile]) -> Profile | None:
    folded = text.casefold()
    for profile in profiles:
        generic = profile.id.split("_")[0].replace("-", " ").casefold()
        name = profile.name_en.split()[0].casefold()
        if generic in folded or name in folded:
            return profile
    return profiles[0] if len(profiles) == 1 else None


def parse_rescue_event(text: str, profiles: list[Profile]) -> dict:
    source = text.strip()
    if not source:
        raise ValueError("event description is required")
    if len(source) > 2000:
        raise ValueError("event description exceeds the 2000 character limit")
    folded = source.casefold()
    profile = _profile_mentioned(source, profiles)

    clinical_reason = next(
        (reason for word, reason in CLINICAL_EVENT_WORDS.items() if word in folded),
        None,
    )
    if clinical_reason:
        event = RescueEvent(
            kind="CLINICAL_REVIEW_REQUIRED",
            profile_id=profile.id if profile else None,
            dose_index=0,
            clinical_reason=clinical_reason,
        )
        return {
            "status": "CLINICAL_REVIEW_REQUIRED",
            "event": asdict(event),
            "questions": [],
            "notice": (
                "HILAL will not convert this clinical event into a catch-up plan. "
                "A pharmacist or prescriber must assess it."
            ),
        }

    kind = "MISSED" if any(word in folded for word in ("missed", "forgot")) else "TAKEN"
    ordinal = re.search(r"\b(first|second|third|1st|2nd|3rd)\b", folded)
    index_by_word = {"first": 0, "1st": 0, "second": 1, "2nd": 1, "third": 2, "3rd": 2}
    dose_index = index_by_word.get(ordinal.group(1), 0) if ordinal else 0
    delay = re.search(r"(\d{1,3})\s*minutes?\s*(?:late|after\s+(?:the\s+)?plan)", folded)
    current_offset = re.search(r"(?:now|currently)\D{0,20}(\d{1,3})\s*minutes?\s*after\s*iftar", folded)
    times = re.findall(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", source)
    actual_time = f"{int(times[0][0]):02d}:{times[0][1]}" if times and kind == "TAKEN" else None

    questions = []
    if profile is None:
        questions.append("Which medicine does this event concern?")
    if kind == "TAKEN" and delay is None and actual_time is None:
        questions.append("What time was the administration taken, or how many minutes late was it?")

    event = RescueEvent(
        kind=kind,
        profile_id=profile.id if profile else None,
        dose_index=dose_index,
        delay_min=int(delay.group(1)) if delay else None,
        actual_time=actual_time,
        current_offset_min=int(current_offset.group(1)) if current_offset else None,
    )
    return {
        "status": "NEEDS_CLARIFICATION" if questions else "AWAITING_CONFIRMATION",
        "event": asdict(event),
        "questions": questions,
        "notice": (
            "This is a structured draft. Recovery starts only after the patient "
            "confirms the medicine, recorded administration, and current time."
        ),
    }


def _wall_to_offset(wall: str, iftar_wall: int) -> int:
    return (hhmm_to_min(wall) - iftar_wall) % 1440


def recover_day(
    profiles: list[Profile],
    calibration: Calibration,
    date: Date,
    events: list[RescueEvent],
    *,
    current_time: str | None = None,
    current_offset_min: int | None = None,
    confirmed: bool = False,
    demo_mode: bool = False,
) -> dict:
    if not confirmed:
        raise ValueError("the rescue facts must be explicitly confirmed")
    if not events:
        raise ValueError("at least one rescue event is required")
    clinical = [event for event in events if event.kind == "CLINICAL_REVIEW_REQUIRED"]
    if clinical:
        return {
            "status": "CLINICAL_REVIEW_REQUIRED",
            "feasible": False,
            "recovered_schedule": None,
            "recorded_administrations": [],
            "reason": clinical[0].clinical_reason,
            "advisory": STANDING_ADVISORY,
            "notice": "HILAL proposes no catch-up dose for a clinical event.",
        }
    missed = [event for event in events if event.kind == "MISSED"]
    if missed:
        return {
            "status": "PHARMACIST_REVIEW_REQUIRED",
            "feasible": False,
            "recovered_schedule": None,
            "recorded_administrations": [],
            "reason": "No product-specific missed-dose instruction is encoded.",
            "advisory": STANDING_ADVISORY,
            "notice": (
                "HILAL will not turn a missed administration into a catch-up or "
                "double-dose instruction. A pharmacist or prescriber must decide."
            ),
        }

    dw = day_window(calibration, date)
    original = solve(profiles, dw.window, demo_mode=demo_mode)
    if not original.feasible:
        return {
            "status": "ORIGINAL_REGIMEN_IMPOSSIBLE",
            "feasible": False,
            "original_schedule": None,
            "recovered_schedule": None,
            "recorded_administrations": [],
            "blocking_constraints": original.blocking_constraints,
            "proof": original.proof,
            "advisory": STANDING_ADVISORY,
            "notice": "Recovery cannot begin because the original daily regimen does not fit.",
        }

    planned = {(dose.profile_id, dose.index): dose for dose in original.schedule}
    fixed: dict[tuple[str, int], int] = {}
    recorded = []
    inferred_now = current_offset_min or 0
    for event in events:
        if event.profile_id is None:
            raise ValueError("every event requires a medication profile")
        key = (event.profile_id, event.dose_index)
        if key not in planned:
            raise ValueError(f"no such scheduled administration: {key}")
        if event.actual_time:
            minute = _wall_to_offset(event.actual_time, dw.window.iftar_wall)
        elif event.delay_min is not None:
            minute = planned[key].t + event.delay_min
        else:
            raise ValueError("a taken administration requires actual_time or delay_min")
        if minute >= dw.window.cycle_min:
            raise ValueError("recorded administration falls outside this dosing cycle")
        fixed[key] = minute
        inferred_now = max(inferred_now, minute, event.current_offset_min or 0)
        recorded.append(
            {
                "profile_id": event.profile_id,
                "dose_index": event.dose_index,
                "planned_time": planned[key].wall,
                "actual_time": dw.window.to_wall(minute),
                "shift_min": minute - planned[key].t,
            }
        )

    if current_time:
        inferred_now = _wall_to_offset(current_time, dw.window.iftar_wall)
    for event in events:
        inferred_now = max(inferred_now, event.current_offset_min or 0)

    result = solve_with_fixed_doses(
        profiles,
        dw.window,
        fixed,
        not_before_min=inferred_now,
        demo_mode=demo_mode,
    )
    schedule = [asdict(dose) | {"recorded": (dose.profile_id, dose.index) in fixed} for dose in result.schedule]
    changed = []
    for dose in result.schedule:
        original_dose = planned[(dose.profile_id, dose.index)]
        if dose.t != original_dose.t:
            changed.append(
                {
                    "profile_id": dose.profile_id,
                    "dose_index": dose.index,
                    "from": original_dose.wall,
                    "to": dose.wall,
                    "shift_min": dose.t - original_dose.t,
                    "recorded": (dose.profile_id, dose.index) in fixed,
                }
            )
    return {
        "status": "RECOVERED" if result.feasible else "NO_VALID_RECOVERY",
        "feasible": result.feasible,
        "date": date.isoformat(),
        "window": dw.window.as_dict(),
        "current_offset_min": inferred_now,
        "original_schedule": [asdict(dose) for dose in original.schedule],
        "recovered_schedule": schedule if result.feasible else None,
        "recorded_administrations": recorded,
        "changes": changed,
        "blocking_constraints": result.blocking_constraints,
        "proof": result.proof,
        "referral_recommended": result.referral_recommended,
        "advisory": STANDING_ADVISORY,
        "notice": (
            "Recorded administrations were preserved as immutable facts. HILAL "
            "changed times only; it did not add, remove, or double a dose."
        ),
    }
