"""
HILAL Rx - core/override.py

PHARMACIST AUTHORITY.

The pharmacist is the decision-maker. HILAL is an instrument. When the solver
says a regimen is impossible, the pharmacist is not stuck - they have three
moves, and all three are legitimate.

BUT NOTE CAREFULLY WHAT AN OVERRIDE IS AND IS NOT.

    An override does NOT overrule the arithmetic.
    Nobody can make 12 hours fit into 9. Not a pharmacist, not a consultant,
    not the MHRA. If a button could "override the maths", the proof was never
    worth anything and the whole product is theatre.

    An override CHANGES THE PREMISE.
    "This 6-hour minimum is a guideline for this product, not a hard limit for
    this patient. Accept 5 hours." That is a clinical judgement, it is the
    pharmacist's to make, and once made the arithmetic is re-run honestly
    against the new premise.

So every override records: WHAT was changed, FROM what, TO what, BY whom, and
WHY. The schedule that results carries that provenance forever. HILAL never
quietly forgets that a constraint was relaxed, and it never claims a schedule
was clean when it was not.

THE THREE MOVES
---------------
1. RELAX      - loosen a specific constraint, with a reason. Solver re-runs.
2. SUBSTITUTE - swap a medicine for a pre-approved alternative. Solver re-runs.
3. PRESCRIBE  - set the times by hand, on clinical judgement, accepting that no
                constraint-satisfying schedule exists. The solver does not run.
                The human owns it, and the record says so.

WHAT AN OVERRIDE STILL CANNOT DO
--------------------------------
- It cannot bypass the VERIFIED gate. An unverified drug rule never solves,
  no matter who asks.
- It cannot generate a dose. HILAL schedules TIMES. It never invents an amount.
- It cannot be applied by anyone but an authenticated reviewer.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timezone

from .profiles import Profile, Status

# Only these fields may be relaxed. Everything else is off limits.
RELAXABLE = {
    "min_interval_min",
    "max_interval_min",
    "min_gap_after_food_min",
    "min_gap_before_food_min",
    "food_state",
    "forced_anchor",
}


class OverrideRefused(RuntimeError):
    """The override is not one HILAL will accept, from anyone."""


@dataclass
class Override:
    """One constraint, relaxed by a named human, for a stated reason."""

    profile_id: str
    field_name: str
    new_value: object
    reason: str
    pharmacist: str
    original_value: object = None
    at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

    def describe(self) -> str:
        return (
            f"{self.profile_id}.{self.field_name}: "
            f"{self.original_value} -> {self.new_value} "
            f"(by {self.pharmacist}: {self.reason})"
        )


def apply_overrides(
    profiles: list[Profile], overrides: list[Override]
) -> list[Profile]:
    """
    Return NEW profiles with the overrides applied. The originals are never
    mutated - the verified rule on disk stays exactly as the pharmacist signed
    it. An override is a decision about THIS PATIENT, not an edit to the rule.
    """
    by_id = {p.id: p for p in profiles}
    out = {p.id: p for p in profiles}

    for o in overrides:
        if not o.reason or not o.reason.strip():
            raise OverrideRefused(
                f"override of {o.profile_id}.{o.field_name} has no reason. "
                f"HILAL will not relax a clinical constraint without one on "
                f"the record."
            )
        if not o.pharmacist or not o.pharmacist.strip():
            raise OverrideRefused("override has no named reviewer")
        if o.field_name not in RELAXABLE:
            raise OverrideRefused(
                f"{o.field_name!r} is not a relaxable constraint. "
                f"Relaxable: {sorted(RELAXABLE)}"
            )
        if o.profile_id not in by_id:
            raise OverrideRefused(f"unknown medicine {o.profile_id!r}")

        current = out[o.profile_id]
        if current.status is Status.PRESCRIPTION_RECORDED:
            raise OverrideRefused(
                "A pharmacist cannot relax a timing instruction recorded from "
                "the prescription. Return the case for prescription review instead."
            )
        o.original_value = getattr(current, o.field_name)
        out[o.profile_id] = replace(current, **{o.field_name: o.new_value})

    return [out[p.id] for p in profiles]


@dataclass
class ManualSchedule:
    """
    PRESCRIBE. The pharmacist sets the times by hand, accepting that no
    constraint-satisfying schedule exists, and takes responsibility.

    HILAL does not check these times against the constraints, because the whole
    point is that the pharmacist has judged the constraints inapplicable. What
    HILAL DOES do is record that fact, permanently, on the schedule.
    """

    times: dict[str, list[int]]      # profile_id -> minutes-from-iftar
    reason: str
    pharmacist: str
    at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

    def validate(self, profiles: list[Profile]) -> None:
        if not self.reason or not self.reason.strip():
            raise OverrideRefused(
                "a manual schedule must carry a clinical reason. HILAL will "
                "not release hand-set medication times without one."
            )
        if not self.pharmacist or not self.pharmacist.strip():
            raise OverrideRefused("manual schedule has no named reviewer")

        known = {p.id for p in profiles}
        missing = known.difference(self.times)
        if missing:
            raise OverrideRefused(
                "manual schedule is missing medicine times for: "
                + ", ".join(sorted(missing))
            )
        for pid, ts in self.times.items():
            if pid not in known:
                raise OverrideRefused(f"unknown medicine {pid!r}")
            expected = next(p.doses_per_day for p in profiles if p.id == pid)
            if len(ts) != expected:
                raise OverrideRefused(
                    f"{pid}: {len(ts)} times given for {expected} daily doses"
                )
            if any(not isinstance(t, int) or t < 0 or t >= 1440 for t in ts):
                raise OverrideRefused(
                    f"{pid}: every hand-set time must be an integer from 0 to 1439 "
                    "minutes after iftar"
                )
            if len(set(ts)) != len(ts):
                raise OverrideRefused(f"{pid}: hand-set dose times must be distinct")


def provenance(
    overrides: list[Override], manual: ManualSchedule | None
) -> dict:
    """
    What the patient and every future reader must be told about this schedule.

    HILAL never claims a schedule was clean when it was not.
    """
    if manual:
        return {
            "clean": False,
            "kind": "PHARMACIST_PRESCRIBED",
            "banner": (
                f"These times were set by hand by {manual.pharmacist}, who "
                f"judged that no constraint-satisfying schedule exists for this "
                f"regimen during the fast. Reason: {manual.reason}"
            ),
            "reviewer": manual.pharmacist,
            "at": manual.at,
            "changes": [],
        }

    if overrides:
        return {
            "clean": False,
            "kind": "APPROVED_WITH_OVERRIDE",
            "banner": (
                f"This schedule is valid only because {overrides[0].pharmacist} "
                f"relaxed {len(overrides)} constraint(s) on clinical judgement. "
                f"The original constraints could not all be satisfied."
            ),
            "reviewer": overrides[0].pharmacist,
            "at": overrides[0].at,
            "changes": [o.describe() for o in overrides],
        }

    return {
        "clean": True,
        "kind": "APPROVED",
        "banner": "All original constraints satisfied. No override was needed.",
        "reviewer": None,
        "at": None,
        "changes": [],
    }
