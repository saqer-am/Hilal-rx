"""
HILAL Rx - core/prescan.py

THE PRE-RAMADAN CONSULTATION.

IDF-DAR guidance says a medication review should happen ONE TO THREE MONTHS
BEFORE the fast. It barely happens, because doing it by hand across six drugs
and thirty shifting windows takes forty-five minutes nobody has.

This module does it in seconds.

THE PROBLEM WITH A SINGLE-DAY OVERRIDE
--------------------------------------
The eating window DRIFTS. Riyadh, Ramadan 2027: 11 h 30 on day 1, 10 h 54 on
day 29. So a pharmacist who relaxes a constraint on day 15 has not fixed day
29, which is tighter still. And nobody should be making that call ON day 15,
at 4am, with the patient already fasting.

WHAT THIS DOES INSTEAD
----------------------
Given the regimen and the whole month, it computes THE MINIMUM RELAXATION that
makes EVERY DAY of the fast feasible - and hands the pharmacist one decision,
before Ramadan begins.

    "Your regimen breaks on day 15.
     The tightest day is day 29, when the fast reaches 13 h 06.

     To cover the whole fast, this medicine's maximum permitted interval must
     go from 12 h 50 to 13 h 06. That is 16 minutes.

     Accept, and all 29 days are schedulable. Decline, and 15 days are not."

The pharmacist is not guessing. They are being told exactly what the arithmetic
requires, and deciding whether it is clinically acceptable for THIS patient.

That is the difference between a tool and a toy.

WHAT THIS IS NOT
----------------
It is NOT a recommendation. HILAL does not say the relaxation is safe. It says
what would be REQUIRED, and a named human decides whether it is acceptable. The
arithmetic is HILAL's. The judgement is the pharmacist's.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date as Date

from .adhan import Calibration
from .month import solve_month
from .override import RELAXABLE, Override, apply_overrides
from .profiles import Profile

# Which way does "relax" go for each constraint?
DIRECTION = {
    "min_interval_min": "down",        # allow doses CLOSER together
    "max_interval_min": "up",          # allow a LONGER gap
    "min_gap_after_food_min": "down",
    "min_gap_before_food_min": "down",
}

HUMAN = {
    "min_interval_min": "minimum permitted spacing between doses",
    "max_interval_min": "maximum permitted interval between doses",
    "min_gap_after_food_min": "minimum gap after food",
    "min_gap_before_food_min": "minimum gap before food",
}


def _fmt(mins: int) -> str:
    return f"{mins // 60} h {mins % 60:02d} min"


@dataclass
class Requirement:
    """What the arithmetic requires. NOT what HILAL recommends."""

    profile_id: str
    medicine: str
    field_name: str
    current: int
    required: int
    delta: int
    binding_day: int
    binding_date: str
    covers_all_days: bool

    def describe(self) -> str:
        d = "increased to" if DIRECTION[self.field_name] == "up" else "reduced to"
        return (
            f"{self.medicine}: {HUMAN[self.field_name]} must be {d} "
            f"{_fmt(self.required)} (currently {_fmt(self.current)}, "
            f"a change of {_fmt(abs(self.delta))}). "
            f"Binding day: day {self.binding_day} ({self.binding_date})."
        )

    def to_override(self, pharmacist: str, reason: str) -> Override:
        return Override(
            profile_id=self.profile_id,
            field_name=self.field_name,
            new_value=self.required,
            reason=reason,
            pharmacist=pharmacist,
        )


@dataclass
class PreScan:
    feasible_days: int
    total_days: int
    first_failure_day: int | None
    first_failure_date: str | None
    tightest_day: int
    tightest_window_min: int
    requirements: list[Requirement]
    unresolvable: list[str]

    @property
    def clean(self) -> bool:
        return self.feasible_days == self.total_days

    @property
    def resolvable(self) -> bool:
        return bool(self.requirements) and not self.unresolvable

    def summary(self) -> str:
        if self.clean:
            return (
                f"All {self.total_days} days of the fast are schedulable with no "
                f"relaxation required.\nTightest day is day {self.tightest_day} "
                f"({_fmt(self.tightest_window_min)} eating window)."
            )

        head = (
            f"THE REGIMEN DOES NOT COVER THE WHOLE FAST.\n\n"
            f"  Feasible on {self.feasible_days} of {self.total_days} days.\n"
            f"  First failure: day {self.first_failure_day} "
            f"({self.first_failure_date}).\n"
            f"  Tightest day: day {self.tightest_day}, eating window "
            f"{_fmt(self.tightest_window_min)}.\n"
        )

        if not self.requirements:
            return head + (
                "\nNo relaxation of a permitted constraint can cover the whole "
                "fast.\nA formulation, frequency or treatment-plan review is "
                "required.\nHILAL proposes no clinical change."
            )

        body = "\nTO COVER EVERY DAY OF THE FAST, THE ARITHMETIC REQUIRES:\n\n"
        for r in self.requirements:
            body += f"  - {r.describe()}\n"

        body += (
            "\nThis is what would be REQUIRED. It is not a recommendation.\n"
            "HILAL does not judge whether it is clinically acceptable.\n"
            "A pharmacist decides, before the fast begins, and their name and\n"
            "reason are recorded on every day of the resulting schedule."
        )

        if self.unresolvable:
            body += "\n\nSTILL BLOCKING (cannot be relaxed):\n"
            for u in self.unresolvable:
                body += f"  - {u}\n"

        return head + body


def _blocking_fields(profiles, cal, start, days, demo_mode) -> set[tuple[str, str]]:
    """Which (medicine, constraint) pairs are actually blocking, across the month?"""
    m = solve_month(profiles, cal, start, days, demo_mode=demo_mode)
    out: set[tuple[str, str]] = set()
    for d in m.days:
        if d.feasible:
            continue
        for label in d.result.blocking_constraints:
            kind, _, rest = label.partition("::")
            pid = rest.split("|")[0]
            field = {
                "MIN_INTERVAL": "min_interval_min",
                "MAX_INTERVAL": "max_interval_min",
                "FOOD": "min_gap_after_food_min",
            }.get(kind)
            if field and field in RELAXABLE:
                out.add((pid, field))
    return out


def _all_feasible(profiles, cal, start, days, demo_mode) -> bool:
    return solve_month(profiles, cal, start, days, demo_mode=demo_mode).all_feasible


def _minimum_value(
    profiles, cal, start, days, demo_mode, pid: str, field: str, current: int
) -> int | None:
    """
    Binary search the MINIMUM relaxation of one constraint that makes EVERY day
    of the fast feasible. Returns None if no permitted value works.

    We search the whole month, not one day, because the window drifts and the
    tightest day is the one that must be satisfied.
    """
    up = DIRECTION[field] == "up"

    def works(v: int) -> bool:
        ov = [Override(pid, field, v, "probe", "probe")]
        try:
            adjusted = apply_overrides(profiles, ov)
        except Exception:
            return False
        return _all_feasible(adjusted, cal, start, days, demo_mode)

    # bounds: relax generously and check it is even possible
    lo, hi = (current, 1440) if up else (0, current)
    extreme = hi if up else lo
    if not works(extreme):
        return None                       # not resolvable by this constraint alone

    # binary search for the least relaxation
    for _ in range(12):
        mid = (lo + hi) // 2
        if up:
            if works(mid):
                hi = mid
            else:
                lo = mid + 1
        else:
            if works(mid):
                lo = mid
            else:
                hi = mid - 1
        if lo >= hi:
            break
    return hi if up else lo


def prescan(
    profiles: list[Profile],
    cal: Calibration,
    start: Date,
    days: int = 30,
    *,
    demo_mode: bool = False,
) -> PreScan:
    """
    THE PRE-RAMADAN CONSULTATION, in one call.

    Solve the whole fast. If it breaks, compute the minimum relaxation of each
    blocking constraint that would cover EVERY day - and hand the pharmacist a
    single decision, before the fast begins.
    """
    m = solve_month(profiles, cal, start, days, demo_mode=demo_mode)
    tight = m.tightest
    ff = m.first_failure
    by_id = {p.id: p for p in profiles}

    scan = PreScan(
        feasible_days=sum(1 for d in m.days if d.feasible),
        total_days=len(m.days),
        first_failure_day=ff.day_index if ff else None,
        first_failure_date=ff.day.date.isoformat() if ff else None,
        tightest_day=tight.day_index,
        tightest_window_min=tight.day.window.eating_window_min,
        requirements=[],
        unresolvable=[],
    )

    if scan.clean:
        return scan

    for pid, field in sorted(_blocking_fields(profiles, cal, start, days, demo_mode)):
        p = by_id.get(pid)
        if not p:
            continue
        current = getattr(p, field)
        if current is None:
            continue

        req = _minimum_value(profiles, cal, start, days, demo_mode, pid, field, current)
        if req is None:
            scan.unresolvable.append(
                f"{p.name_en}: {HUMAN[field]} cannot be relaxed enough to cover "
                f"the fast on its own."
            )
            continue

        scan.requirements.append(
            Requirement(
                profile_id=pid,
                medicine=p.name_en,
                field_name=field,
                current=current,
                required=req,
                delta=req - current,
                binding_day=tight.day_index,
                binding_date=tight.day.date.isoformat(),
                covers_all_days=True,
            )
        )

    return scan
