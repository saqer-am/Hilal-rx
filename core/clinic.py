"""Deterministic clinic-scale prioritisation for HILAL Rx.

Clinic Autopilot does not diagnose or recommend treatment. It runs the same
month solver and resilience analysis used for one person, then ranks the
cases whose arithmetic gives a pharmacist something concrete to review.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date as Date

from .adhan import Calibration
from .month import MonthResult, solve_month
from .prescan import PreScan, prescan
from .profiles import Profile
from .resilience import RoutineProfile, ResilienceResult, stress_test_month
from .solve import STANDING_ADVISORY


@dataclass(frozen=True)
class ClinicCase:
    case_id: str
    label: str
    calibration: Calibration
    start_date: Date
    days: int
    profiles: list[Profile]
    routine: RoutineProfile | None = None
    demo_mode: bool = False


_CATEGORY_BASE = {
    "IMPOSSIBLE": 4000,
    "NEEDS_PHARMACIST": 3000,
    "FRAGILE": 2000,
    "CLEAN": 1000,
}


def _category(
    month: MonthResult,
    scan: PreScan | None,
    resilience: ResilienceResult | None,
    profiles: list[Profile],
) -> tuple[str, list[str], str]:
    reasons: list[str] = []
    escalation = any(profile.escalates for profile in profiles)

    if month.first_failure is not None:
        if scan and scan.resolvable:
            reasons.append(
                "The regimen stops fitting during the fast, but a permitted "
                "constraint relaxation can be quantified for pharmacist review."
            )
            return "NEEDS_PHARMACIST", reasons, "Review the minimum arithmetic concession."
        reasons.append("No permitted timing relaxation covers the whole fast.")
        return "IMPOSSIBLE", reasons, "Review the formulation, frequency, or treatment plan."

    if escalation:
        names = ", ".join(profile.name_en for profile in profiles if profile.escalates)
        reasons.append(f"Fasting-risk rule requires pharmacist review: {names}.")
        return "NEEDS_PHARMACIST", reasons, "Review the fasting-risk flag."

    if resilience and resilience.robust_days < resilience.total_days:
        reasons.append(
            f"Theoretical fit survives on {resilience.theoretical_feasible_days} of "
            f"{resilience.total_days} days, but the confirmed routine is robust on "
            f"only {resilience.robust_days}."
        )
        return "FRAGILE", reasons, "Review the routine assumptions and timing buffer."

    reasons.append("All evaluated days fit the recorded constraints.")
    return "CLEAN", reasons, "No arithmetic exception to review."


def _priority_score(
    category: str,
    month: MonthResult,
    resilience: ResilienceResult | None,
) -> int:
    score = _CATEGORY_BASE[category]
    if month.first_failure is not None:
        score += max(0, 100 - month.first_failure.day_index)
    if resilience:
        score += resilience.fragile_days * 2 + resilience.impossible_days * 4
    return score


def _brief(
    case: ClinicCase,
    category: str,
    month: MonthResult,
    scan: PreScan | None,
    resilience: ResilienceResult | None,
    decision_request: str,
) -> dict:
    feasible_days = sum(1 for day in month.days if day.feasible)
    first_failure = month.first_failure
    requirements = [requirement.describe() for requirement in scan.requirements] if scan else []
    medicine_names = [profile.name_en for profile in case.profiles]

    english = (
        f"{case.label}: {category.replace('_', ' ').title()}. "
        f"The prescriber-authorised regimen contains {len(case.profiles)} medicine(s). "
        f"The arithmetic fits {feasible_days} of {len(month.days)} evaluated days. "
    )
    if first_failure:
        english += (
            f"First failure is day {first_failure.day_index} "
            f"({first_failure.day.date.isoformat()}). "
        )
    if resilience:
        english += (
            f"The confirmed routine is robust on {resilience.robust_days} of "
            f"{resilience.total_days} days. "
        )
    english += decision_request

    # This is a bounded template, not machine translation of clinical advice.
    arabic = (
        f"{case.label}: التصنيف {category}. "
        f"الجدول الموصوف يحتوي على {len(case.profiles)} دواء/أدوية. "
        f"الحساب ينجح في {feasible_days} من {len(month.days)} يوماً. "
        "هذه نتيجة حسابية للمراجعة وليست توصية علاجية."
    )
    return {
        "mode": "BOUNDED_TEMPLATE",
        "facts": {
            "medicine_names": medicine_names,
            "feasible_days": feasible_days,
            "total_days": len(month.days),
            "first_failure_day": first_failure.day_index if first_failure else None,
            "first_failure_date": (
                first_failure.day.date.isoformat() if first_failure else None
            ),
            "minimum_requirements": requirements,
            "robust_days": resilience.robust_days if resilience else None,
        },
        "en": english,
        "ar": arabic,
        "decision_request": decision_request,
        "notice": "Arithmetic summary only. HILAL proposes no clinical change.",
    }


def triage_clinic(cases: list[ClinicCase]) -> dict:
    """Solve and rank up to 100 cases using explicit, auditable rules."""

    if not cases:
        raise ValueError("at least one clinic case is required")
    if len(cases) > 100:
        raise ValueError("clinic triage is limited to 100 cases per request")

    seen: set[str] = set()
    queue = []
    total_patient_days = 0
    for case in cases:
        if not case.case_id.strip():
            raise ValueError("every clinic case requires a case_id")
        if case.case_id in seen:
            raise ValueError(f"duplicate clinic case_id: {case.case_id}")
        seen.add(case.case_id)
        if not case.profiles:
            raise ValueError(f"{case.case_id}: at least one medicine is required")

        month = solve_month(
            case.profiles,
            case.calibration,
            case.start_date,
            case.days,
            demo_mode=case.demo_mode,
        )
        total_patient_days += len(month.days)
        scan = None
        if month.first_failure is not None:
            scan = prescan(
                case.profiles,
                case.calibration,
                case.start_date,
                case.days,
                demo_mode=case.demo_mode,
            )
        resilience = None
        if case.routine is not None:
            resilience = stress_test_month(
                case.profiles,
                case.calibration,
                case.start_date,
                case.days,
                case.routine,
                demo_mode=case.demo_mode,
            )

        category, reasons, decision_request = _category(
            month, scan, resilience, case.profiles
        )
        score = _priority_score(category, month, resilience)
        first_failure = month.first_failure
        queue.append(
            {
                "case_id": case.case_id,
                "label": case.label,
                "category": category,
                "priority_score": score,
                "reasons": reasons,
                "medication_ids": [profile.id for profile in case.profiles],
                "feasible_days": sum(1 for day in month.days if day.feasible),
                "total_days": len(month.days),
                "first_failure_day": (
                    first_failure.day_index if first_failure else None
                ),
                "first_failure_date": (
                    first_failure.day.date.isoformat() if first_failure else None
                ),
                "requirements": (
                    [asdict(requirement) for requirement in scan.requirements]
                    if scan
                    else []
                ),
                "resilience": resilience.as_dict() if resilience else None,
                "brief": _brief(
                    case,
                    category,
                    month,
                    scan,
                    resilience,
                    decision_request,
                ),
            }
        )

    queue.sort(key=lambda item: (-item["priority_score"], item["case_id"]))
    counts = {
        category: sum(1 for item in queue if item["category"] == category)
        for category in _CATEGORY_BASE
    }
    return {
        "status": "TRIAGED",
        "patients_evaluated": len(queue),
        "patient_days_evaluated": total_patient_days,
        "counts": counts,
        "queue": queue,
        "ranking_rule": (
            "IMPOSSIBLE, then NEEDS_PHARMACIST, then FRAGILE, then CLEAN; "
            "earlier failures and more non-robust days rank first."
        ),
        "notification_ready": [
            item["case_id"] for item in queue if item["category"] != "CLEAN"
        ],
        "advisory": STANDING_ADVISORY,
        "notice": (
            "Clinic Autopilot is an arithmetic worklist, not an autonomous "
            "clinical decision-maker. No dose, diagnosis, or treatment change "
            "is generated."
        ),
    }
