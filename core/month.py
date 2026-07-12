"""
HILAL Rx - core/month.py

Solve the regimen across EVERY DAY of the fast.

WHY THIS EXISTS
---------------
The eating window is not constant. Fajr and Maghrib move every day, so the
window moves every day, so FEASIBILITY MOVES EVERY DAY.

    Riyadh, Ramadan 2027:  day 1  window = 11 h 30
                           day 29 window = 10 h 52

A regimen that fits comfortably on day 1 can become PROVABLY IMPOSSIBLE later
in the month, as the window closes. The patient would discover this by getting
it wrong, three weeks in, alone, at 4am.

HILAL computes it before the fast begins, and names the day.

    "Your regimen is feasible today. On day 23 the eating window shrinks to
     10 h 58, below what your antibiotic requires. Review this now."

That is a predictive, provable, per-day output. No reminder app can produce it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date as Date

from .adhan import Calibration, DayWindow, month_windows
from .profiles import Profile
from .solve import SolveResult, solve


@dataclass
class DayResult:
    day_index: int          # 1-based day of the fast
    day: DayWindow
    result: SolveResult

    @property
    def feasible(self) -> bool:
        return self.result.feasible


@dataclass
class MonthResult:
    days: list[DayResult]
    calibration: Calibration
    skipped: list[dict] = field(default_factory=list)

    @property
    def high_latitude_days(self) -> list[DayResult]:
        """Days whose WINDOW itself is contested. Approval must be blocked."""
        return [d for d in self.days if d.day.high_latitude_uncertainty]

    @property
    def approval_blocked(self) -> bool:
        return bool(self.high_latitude_days or self.skipped)

    @property
    def all_feasible(self) -> bool:
        return all(d.feasible for d in self.days)

    @property
    def all_infeasible(self) -> bool:
        return not any(d.feasible for d in self.days)

    @property
    def first_failure(self) -> DayResult | None:
        """The day it breaks. The single most valuable number in the product."""
        for d in self.days:
            if not d.feasible:
                return d
        return None

    @property
    def tightest(self) -> DayResult:
        return min(self.days, key=lambda d: d.day.window.eating_window_min)

    def summary(self) -> str:
        if self.all_feasible:
            t = self.tightest
            return (
                f"Feasible on all {len(self.days)} days.\n"
                f"Tightest day is day {t.day_index} ({t.day.date}), when the "
                f"eating window narrows to "
                f"{t.day.window.eating_window_min // 60} h "
                f"{t.day.window.eating_window_min % 60:02d} min."
            )

        if self.all_infeasible:
            return (
                f"NO VALID SCHEDULE ON ANY DAY of the fast.\n"
                f"This regimen cannot be taken while fasting without review."
            )

        f = self.first_failure
        w = f.day.window
        ok = sum(1 for d in self.days if d.feasible)
        return (
            f"WARNING - THE REGIMEN BREAKS PART-WAY THROUGH THE FAST.\n\n"
            f"  Feasible for the first {f.day_index - 1} days.\n"
            f"  On DAY {f.day_index} ({f.day.date}) the eating window narrows to "
            f"{w.eating_window_min // 60} h {w.eating_window_min % 60:02d} min "
            f"and no valid schedule exists.\n"
            f"  {ok} of {len(self.days)} days are schedulable.\n\n"
            f"This is not a reminder. It is a prediction, and it is provable.\n"
            f"Pharmacist review should happen BEFORE the fast begins, not on day "
            f"{f.day_index}."
        )


def solve_month(
    profiles: list[Profile],
    cal: Calibration,
    start: Date,
    days: int = 30,
    *,
    demo_mode: bool = False,
) -> MonthResult:
    """Solve the regimen for every day of the fast."""
    windows, skipped = month_windows(cal, start, days)
    out: list[DayResult] = []
    for i, dw in enumerate(windows, start=1):
        out.append(
            DayResult(
                day_index=i,
                day=dw,
                result=solve(profiles, dw.window, demo_mode=demo_mode),
            )
        )
    return MonthResult(days=out, calibration=cal, skipped=skipped)
