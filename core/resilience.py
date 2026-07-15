"""Deterministic real-life tolerance analysis for HILAL Rx.

The AI-facing boundary may translate a person's words into a small routine
schema. This module owns every number: it repeatedly runs the existing solver
against progressively smaller usable windows and reports the exact boundary.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from datetime import date as Date

from .adhan import Calibration, month_windows
from .profiles import Profile
from .solve import STANDING_ADVISORY, solve
from .window import IFTAR_MEAL_MIN, SUHOOR_MEAL_MIN, Window, build_window_exact


@dataclass(frozen=True)
class RoutineProfile:
    iftar_delay_min: int = 0
    suhoor_advance_min: int = 0
    variability_min: int = 0
    confirmed: bool = False
    source_text: str = ""
    unmodelled_factors: tuple[str, ...] = field(default_factory=tuple)

    def __post_init__(self) -> None:
        for name in ("iftar_delay_min", "suhoor_advance_min", "variability_min"):
            value = getattr(self, name)
            if not 0 <= value <= 180:
                raise ValueError(f"{name} must be between 0 and 180 minutes")

    @property
    def expected_window_loss_min(self) -> int:
        return self.iftar_delay_min + self.suhoor_advance_min

    @property
    def worst_case_window_loss_min(self) -> int:
        return self.expected_window_loss_min + 2 * self.variability_min


@dataclass
class ResilienceDay:
    day_index: int
    date: str
    theoretical_feasible: bool
    max_window_loss_min: int | None
    expected_window_loss_min: int
    worst_case_window_loss_min: int
    survival_rate: float
    classification: str


@dataclass
class ResilienceResult:
    theoretical_feasible_days: int
    robust_days: int
    fragile_days: int
    impossible_days: int
    total_days: int
    first_fragile_day: int | None
    smallest_expected_buffer_min: int | None
    scenarios_evaluated: int
    routine: RoutineProfile
    calendar: list[ResilienceDay]

    def as_dict(self) -> dict:
        routine = asdict(self.routine)
        routine["unmodelled_factors"] = list(routine["unmodelled_factors"])
        return {
            "theoretical_feasible_days": self.theoretical_feasible_days,
            "robust_days": self.robust_days,
            "fragile_days": self.fragile_days,
            "impossible_days": self.impossible_days,
            "total_days": self.total_days,
            "first_fragile_day": self.first_fragile_day,
            "smallest_expected_buffer_min": self.smallest_expected_buffer_min,
            "scenarios_evaluated": self.scenarios_evaluated,
            "routine": routine,
            "calendar": [asdict(day) for day in self.calendar],
            "advisory": STANDING_ADVISORY,
            "notice": (
                "This is a deterministic routine-stress simulation, not a clinical "
                "risk score or treatment recommendation. HILAL does not change a dose."
            ),
        }


def parse_routine(text: str) -> dict:
    """Translate bounded natural-language timing statements into a draft routine."""

    source = text.strip()
    if not source:
        raise ValueError("routine description is required")
    if len(source) > 2000:
        raise ValueError("routine description exceeds the 2000 character demo limit")

    iftar_delay = _first_int(
        source,
        (
            r"(?:eat|meal|available|medicine)[^\d]{0,30}(\d+)\s*minutes?\s*after\s*iftar",
            r"iftar[^\d]{0,20}(?:delay|late)[^\d]{0,10}(\d+)\s*minutes?",
        ),
    )
    suhoor_advance = _first_int(
        source,
        (
            r"(?:finish|stop|wake|available)[^\d]{0,30}(\d+)\s*minutes?\s*before\s*(?:fajr|suhoor cutoff)",
            r"suhoor[^\d]{0,20}(?:early|advance)[^\d]{0,10}(\d+)\s*minutes?",
        ),
    )
    variability = _first_int(
        source,
        (
            r"(?:plus\s*(?:or|/)\s*minus|\+/-|variability|varies by)[^\d]{0,10}(\d+)\s*minutes?",
        ),
    )

    factors = []
    for phrase, label in (
        ("taraweeh", "Taraweeh attendance"),
        ("shift", "work shift"),
        ("commute", "commute"),
        ("travel", "travel"),
        ("sleep", "sleep period"),
    ):
        if phrase in source.casefold():
            factors.append(label)

    questions = []
    if iftar_delay is None and suhoor_advance is None:
        questions.append(
            "How many minutes of the eating window are normally lost to a late iftar or early suhoor cutoff?"
        )
    if factors:
        questions.append(
            "Convert unavailable activities into expected minutes lost at the start or end of the eating window; HILAL will not guess their duration."
        )

    routine = RoutineProfile(
        iftar_delay_min=iftar_delay or 0,
        suhoor_advance_min=suhoor_advance or 0,
        variability_min=variability or 0,
        confirmed=False,
        source_text=source,
        unmodelled_factors=tuple(factors),
    )
    routine_data = asdict(routine)
    routine_data["unmodelled_factors"] = list(routine_data["unmodelled_factors"])
    return {
        "status": "NEEDS_CLARIFICATION" if questions else "AWAITING_CONFIRMATION",
        "agent_mode": "BOUNDED_ROUTINE_PARSER",
        "routine": routine_data,
        "questions": questions,
        "notice": (
            "The parsed routine is a draft. Stress testing starts only after the user "
            "confirms the numeric assumptions."
        ),
    }


def _first_int(text: str, patterns: tuple[str, ...]) -> int | None:
    for pattern in patterns:
        match = re.search(pattern, text, re.I)
        if match:
            value = int(match.group(1))
            if value > 180:
                raise ValueError("routine timing losses are limited to 180 minutes")
            return value
    return None


def reduced_window(
    base: Window,
    *,
    iftar_delay_min: int = 0,
    suhoor_advance_min: int = 0,
) -> Window:
    """Build a smaller usable window while preserving the true daily cycle."""

    loss = iftar_delay_min + suhoor_advance_min
    eating = base.eating_window_min - loss
    minimum = IFTAR_MEAL_MIN + SUHOOR_MEAL_MIN
    if eating < minimum:
        raise ValueError("routine leaves too little time to contain both meal anchors")
    return build_window_exact(
        iftar_wall_min=(base.iftar_wall + iftar_delay_min) % 1440,
        suhoor_end_wall_min=(base.suhoor_end_wall - suhoor_advance_min) % 1440,
        eating_window_min=eating,
        fast_duration_min=base.fast_duration_min + loss,
    )


def _feasible_with_loss(
    profiles: list[Profile],
    base: Window,
    loss: int,
    *,
    demo_mode: bool,
) -> bool:
    try:
        window = reduced_window(base, iftar_delay_min=loss)
    except ValueError:
        return False
    return solve(profiles, window, demo_mode=demo_mode).feasible


def maximum_window_loss(
    profiles: list[Profile],
    base: Window,
    *,
    demo_mode: bool = False,
) -> int | None:
    """Largest continuous usable-window loss tolerated by the existing solver."""

    if not _feasible_with_loss(profiles, base, 0, demo_mode=demo_mode):
        return None
    minimum = IFTAR_MEAL_MIN + SUHOOR_MEAL_MIN
    lo, hi = 0, max(0, base.eating_window_min - minimum)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if _feasible_with_loss(profiles, base, mid, demo_mode=demo_mode):
            lo = mid
        else:
            hi = mid - 1

    while lo < base.eating_window_min - minimum and _feasible_with_loss(
        profiles, base, lo + 1, demo_mode=demo_mode
    ):
        lo += 1
    return lo


def _scenario_values(expected: int, variability: int) -> list[int]:
    maximum = expected + variability
    values = list(range(0, maximum + 1, 5))
    if values[-1] != maximum:
        values.append(maximum)
    return values


def stress_test_month(
    profiles: list[Profile],
    calibration: Calibration,
    start: Date,
    days: int,
    routine: RoutineProfile,
    *,
    demo_mode: bool = False,
) -> ResilienceResult:
    """Measure theoretical feasibility and real-life timing resilience per day."""

    if not routine.confirmed:
        raise ValueError("routine assumptions must be explicitly confirmed")
    windows, _ = month_windows(calibration, start, days)
    iftar_scenarios = _scenario_values(
        routine.iftar_delay_min, routine.variability_min
    )
    suhoor_scenarios = _scenario_values(
        routine.suhoor_advance_min, routine.variability_min
    )
    combinations = [a + b for a in iftar_scenarios for b in suhoor_scenarios]
    calendar: list[ResilienceDay] = []

    for day_index, day in enumerate(windows, start=1):
        tolerance = maximum_window_loss(
            profiles, day.window, demo_mode=demo_mode
        )
        if tolerance is None:
            survival_rate = 0.0
            classification = "IMPOSSIBLE"
        else:
            survived = sum(1 for loss in combinations if loss <= tolerance)
            survival_rate = survived / len(combinations)
            classification = (
                "ROBUST"
                if routine.worst_case_window_loss_min <= tolerance
                else "FRAGILE"
            )
        calendar.append(
            ResilienceDay(
                day_index=day_index,
                date=day.date.isoformat(),
                theoretical_feasible=tolerance is not None,
                max_window_loss_min=tolerance,
                expected_window_loss_min=routine.expected_window_loss_min,
                worst_case_window_loss_min=routine.worst_case_window_loss_min,
                survival_rate=round(survival_rate, 4),
                classification=classification,
            )
        )

    fragile = [day for day in calendar if day.classification == "FRAGILE"]
    impossible = [day for day in calendar if day.classification == "IMPOSSIBLE"]
    feasible = [day for day in calendar if day.max_window_loss_min is not None]
    buffers = [
        day.max_window_loss_min - routine.expected_window_loss_min
        for day in feasible
        if day.max_window_loss_min is not None
    ]
    first_non_robust = next(
        (day.day_index for day in calendar if day.classification != "ROBUST"),
        None,
    )
    return ResilienceResult(
        theoretical_feasible_days=len(feasible),
        robust_days=sum(1 for day in calendar if day.classification == "ROBUST"),
        fragile_days=len(fragile),
        impossible_days=len(impossible),
        total_days=len(calendar),
        first_fragile_day=first_non_robust,
        smallest_expected_buffer_min=min(buffers) if buffers else None,
        scenarios_evaluated=len(combinations) * len(calendar),
        routine=routine,
        calendar=calendar,
    )
