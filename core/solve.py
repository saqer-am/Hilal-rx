"""
HILAL Rx - core/solve.py

The deterministic core. Every schedule, every conflict, every escalation is
produced here. No language model touches this file.

Constraints are attached to ASSUMPTION LITERALS, one per constraint group, so
that when the model is infeasible CP-SAT can hand back the minimal subset of
groups responsible. That subset IS the blocking-constraint set shown to the
pharmacist.

Time domain: minutes-from-iftar. See core/window.py.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from .profiles import FoodState, Profile, demo_stamp, gate
from .window import DAY_MIN, SLOT_MIN, Window

STANDING_ADVISORY = "Always confirm timing changes with your pharmacist."


# ---------------------------------------------------------------- result types

@dataclass
class Dose:
    profile_id: str
    name_en: str
    name_ar: str
    index: int
    t: int            # minutes-from-iftar
    wall: str         # 'HH:MM'
    rationale: str    # WHY this dose sits here - shown to the pharmacist


@dataclass
class SolveResult:
    feasible: bool
    schedule: list[Dose] = field(default_factory=list)
    blocking_constraints: list[str] = field(default_factory=list)
    proof: str = ""
    escalations: list[str] = field(default_factory=list)
    demo_warning: str | None = None
    status: str = "DRAFT"   # never APPROVED from here - a human does that
    fit_status: str = "FITS"  # FITS | TIGHT | IMPOSSIBLE
    referral_recommended: bool = False
    advisory: str = STANDING_ADVISORY


# ------------------------------------------------------------------ the model

class _Model:
    """Builds the CP-SAT model and tracks assumption literals per group."""

    def __init__(
        self,
        profiles: list[Profile],
        w: Window,
        *,
        slot_exempt: set[tuple[str, int]] | None = None,
    ):
        self.p = profiles
        self.w = w
        self.slot_exempt = slot_exempt or set()
        self.m = cp_model.CpModel()
        self.t: dict[str, list[cp_model.IntVar]] = {}
        self.lits: dict[str, cp_model.IntVar] = {}   # group label -> literal
        self._build_vars()

    # -- assumption-literal plumbing -------------------------------------
    def _lit(self, label: str) -> cp_model.IntVar:
        if label not in self.lits:
            lit = self.m.NewBoolVar(f"assume::{label}")
            self.lits[label] = lit
        return self.lits[label]

    def _build_vars(self) -> None:
        # Wide domain [0, DAY_MIN-1]. The eating-window restriction is itself a
        # droppable constraint group, so it can appear in the unsat core.
        for p in self.p:
            self.t[p.id] = [
                self.m.NewIntVar(0, DAY_MIN - 1, f"t[{p.id}][{i}]")
                for i in range(p.doses_per_day)
            ]
            # doses of one drug are ordered
            for i in range(p.doses_per_day - 1):
                self.m.Add(self.t[p.id][i] < self.t[p.id][i + 1])
            # slot discretisation
            for index, v in enumerate(self.t[p.id]):
                # A recorded real-world administration may occur at any minute.
                # HILAL preserves it exactly; only generated times use 15-minute
                # display slots.
                if (p.id, index) not in self.slot_exempt:
                    self.m.AddModuloEquality(0, v, SLOT_MIN)

    # -- constraint groups ------------------------------------------------
    def add_in_window(self) -> None:
        W = self.w.eating_window_min
        for p in self.p:
            if not p.is_oral:
                continue  # non-oral routes: user-toggled, default unconstrained
            lit = self._lit(f"IN_WINDOW::{p.id}")
            for v in self.t[p.id]:
                self.m.Add(v <= W).OnlyEnforceIf(lit)

    def add_min_interval(self) -> None:
        for p in self.p:
            if p.min_interval_min is None or p.doses_per_day < 2:
                continue
            lit = self._lit(f"MIN_INTERVAL::{p.id}")
            for i in range(p.doses_per_day - 1):
                self.m.Add(
                    self.t[p.id][i + 1] - self.t[p.id][i] >= p.min_interval_min
                ).OnlyEnforceIf(lit)

    def add_max_interval(self) -> None:
        """Includes the OVERNIGHT WRAP: (t_first + 1440) - t_last <= max."""
        for p in self.p:
            if p.max_interval_min is None:
                continue
            lit = self._lit(f"MAX_INTERVAL::{p.id}")
            ts = self.t[p.id]
            for i in range(p.doses_per_day - 1):
                self.m.Add(ts[i + 1] - ts[i] <= p.max_interval_min).OnlyEnforceIf(lit)
            # the wrap - this is the constraint everyone forgets.
            # cycle_min is the TRUE day length (1440 normally, 1380/1500 across
            # a DST boundary). Hardcoding 1440 here is an hour out on two days
            # a year, and this constraint is what the mid-month failure rests on.
            self.m.Add(
                (ts[0] + self.w.cycle_min) - ts[-1] <= p.max_interval_min
            ).OnlyEnforceIf(lit)

    def add_food(self) -> None:
        w = self.w
        for p in self.p:
            if p.food_state is FoodState.ANY and not p.forced_anchor:
                continue
            lit = self._lit(f"FOOD::{p.id}")

            for i, v in enumerate(self.t[p.id]):
                if p.forced_anchor == "iftar":
                    self.m.Add(v >= w.iftar_meal_start).OnlyEnforceIf(lit)
                    self.m.Add(v <= w.iftar_meal_end).OnlyEnforceIf(lit)

                elif p.forced_anchor == "suhoor":
                    self.m.Add(v >= w.suhoor_meal_start).OnlyEnforceIf(lit)
                    self.m.Add(v <= w.suhoor_meal_end).OnlyEnforceIf(lit)

                elif p.food_state is FoodState.WITH_FOOD:
                    # sits at one of the two meals
                    at_iftar = self.m.NewBoolVar(f"{p.id}[{i}]@iftar")
                    self.m.Add(v >= w.iftar_meal_start).OnlyEnforceIf([lit, at_iftar])
                    self.m.Add(v <= w.iftar_meal_end).OnlyEnforceIf([lit, at_iftar])
                    self.m.Add(v >= w.suhoor_meal_start).OnlyEnforceIf(
                        [lit, at_iftar.Not()]
                    )
                    self.m.Add(v <= w.suhoor_meal_end).OnlyEnforceIf(
                        [lit, at_iftar.Not()]
                    )

                elif p.food_state is FoodState.EMPTY_STOMACH:
                    lo = w.iftar_meal_end + p.min_gap_after_food_min
                    hi = w.suhoor_meal_start - p.min_gap_before_food_min
                    self.m.Add(v >= lo).OnlyEnforceIf(lit)
                    self.m.Add(v <= hi).OnlyEnforceIf(lit)

    def add_spacing(self) -> None:
        by_tag: dict[str, list[Profile]] = {}
        for p in self.p:
            for tag in p.tags:
                by_tag.setdefault(tag, []).append(p)

        for a in self.p:
            for sc in a.spacing_conflicts:
                for b in by_tag.get(sc.with_tag, []):
                    if b.id == a.id:
                        continue
                    label = f"SPACING::{a.id}|{b.id}"
                    lit = self._lit(label)
                    sep = int(sc.min_separation_h * 60)
                    for va in self.t[a.id]:
                        for vb in self.t[b.id]:
                            side = self.m.NewBoolVar("")
                            self.m.Add(va - vb >= sep).OnlyEnforceIf([lit, side])
                            self.m.Add(vb - va >= sep).OnlyEnforceIf([lit, side.Not()])

    def add_objective(self) -> None:
        """Soft preferences only. Never a hard constraint, never an assumption."""
        terms = []
        W = self.w.eating_window_min
        for p in self.p:
            if p.preferred_window == "early":
                terms.extend(self.t[p.id])
            elif p.preferred_window == "late":
                terms.extend([W - v for v in self.t[p.id]])
        if terms:
            self.m.Minimize(sum(terms))

    def build(self, *, assumptions: bool = True) -> None:
        self.add_in_window()
        self.add_min_interval()
        self.add_max_interval()
        self.add_food()
        self.add_spacing()
        self.add_objective()
        if assumptions:
            # assumptions are used for core extraction only. During MUS
            # minimisation we fix the literals directly instead, so they must
            # NOT also be asserted as assumptions or the model is trivially
            # infeasible the moment we relax one.
            for lit in self.lits.values():
                self.m.AddAssumption(lit)


# ------------------------------------------------------------------ rationale

def _rationale(p: Profile, t: int, w: Window) -> str:
    bits = []
    if p.forced_anchor:
        bits.append(f"label rule anchors this to {p.forced_anchor}")
    elif p.food_state is FoodState.WITH_FOOD:
        meal = "iftar" if t <= w.iftar_meal_end else "suhoor"
        bits.append(f"must be taken with food -> placed at {meal}")
    elif p.food_state is FoodState.EMPTY_STOMACH:
        bits.append(
            f"empty stomach: >={p.min_gap_after_food_min} min after a meal, "
            f">={p.min_gap_before_food_min} min before the next"
        )
    if p.min_interval_min:
        bits.append(f"min interval {p.min_interval_min // 60} h")
    if p.max_interval_min:
        bits.append(f"max interval {p.max_interval_min // 60} h")
    if p.preferred_window:
        bits.append(f"preferred {p.preferred_window} in the window")
    for conflict in p.spacing_conflicts:
        gap_min = int(conflict.min_separation_h * 60)
        bits.append(
            f"kept >={gap_min // 60} h {gap_min % 60:02d} min from "
            f"{conflict.with_tag.replace('_', ' ')} medicines"
        )
    return "; ".join(bits) or "no timing constraint"


# ------------------------------------------------- minimal unsatisfiable subset

def _infeasible_with(
    profiles: list[Profile], w: Window, keep: set[str]
) -> bool:
    """Is the model still infeasible when ONLY `keep` is enforced?"""
    mdl = _Model(profiles, w)
    mdl.build(assumptions=False)
    # enforce only the kept groups; relax the rest by fixing their literal false
    for label, lit in mdl.lits.items():
        mdl.m.Add(lit == (1 if label in keep else 0))
    s = cp_model.CpSolver()
    s.parameters.max_time_in_seconds = 5.0
    return s.Solve(mdl.m) == cp_model.INFEASIBLE


def _minimise_core(
    profiles: list[Profile], w: Window, candidates: list[str]
) -> list[str]:
    """
    Deletion-based MUS. Try removing each constraint group; if the model stays
    infeasible without it, it was not part of the conflict. What survives is a
    minimal blocking set - every member is genuinely load-bearing.
    """
    keep = set(candidates)
    for label in list(candidates):
        trial = keep - {label}
        if not trial:
            continue
        if _infeasible_with(profiles, w, trial):
            keep = trial          # still broken without it -> it was noise
    return sorted(keep)


# --------------------------------------------------------------------- solve

def solve(
    profiles: list[Profile], w: Window, *, demo_mode: bool = False
) -> SolveResult:
    """
    Solve, or prove infeasibility.

    Raises UnverifiedProfileError if any profile fails the verification gate.
    Never returns status APPROVED. Only a pharmacist can do that.
    """
    gate(profiles, demo_mode=demo_mode)          # THE GATE. Before anything else.

    mdl = _Model(profiles, w)
    mdl.build()

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10.0
    status = solver.Solve(mdl.m)

    escalations = [
        f"{p.name_en}: {p.fasting_hazard or 'narrow therapeutic index'} "
        f"-> mandatory pharmacist review. HILAL proposes no dose."
        for p in profiles
        if p.escalates
    ]
    warn = demo_stamp(profiles)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        sched = []
        for p in profiles:
            for i, v in enumerate(mdl.t[p.id]):
                t = solver.Value(v)
                sched.append(
                    Dose(
                        profile_id=p.id,
                        name_en=p.name_en,
                        name_ar=p.name_ar,
                        index=i,
                        t=t,
                        wall=w.to_wall(t),
                        rationale=_rationale(p, t, w),
                    )
                )
        sched.sort(key=lambda d: d.t)
        referral_recommended = bool(escalations)
        return SolveResult(
            feasible=True,
            schedule=sched,
            escalations=escalations,
            demo_warning=warn,
            status=(
                "PHARMACIST_REVIEW_REQUIRED"
                if referral_recommended
                else "SOLVER_COMPLETE"
            ),
            fit_status="TIGHT" if referral_recommended else "FITS",
            referral_recommended=referral_recommended,
        )

    # INFEASIBLE -> extract the MINIMAL blocking set
    from .proof import render_proof

    core_idx = solver.SufficientAssumptionsForInfeasibility()
    lit_index = {mdl.lits[l].Index(): l for l in mdl.lits}
    sufficient = sorted({lit_index[i] for i in core_idx if i in lit_index})

    # CP-SAT returns a SUFFICIENT core, not a minimal one. A pharmacist needs
    # the minimal set - the constraints that are ACTUALLY in conflict, not
    # every constraint that happened to be in the model. Deletion-based MUS:
    # drop each candidate; if the model is still infeasible without it, it was
    # never part of the conflict.
    blocking = _minimise_core(profiles, w, sufficient)

    return SolveResult(
        feasible=False,
        blocking_constraints=blocking,
        proof=render_proof(profiles, w, blocking),
        escalations=escalations,
        demo_warning=warn,
        status="PHARMACIST_REVIEW_REQUIRED",
        fit_status="IMPOSSIBLE",
        referral_recommended=True,
    )


def solve_with_fixed_doses(
    profiles: list[Profile],
    w: Window,
    fixed_doses: dict[tuple[str, int], int],
    *,
    not_before_min: int = 0,
    demo_mode: bool = False,
) -> SolveResult:
    """Re-solve while preserving administrations the patient already recorded.

    This is the deterministic boundary used by Live Rescue. Fixed doses are
    hard facts, not preferences. Every unrecorded administration is constrained
    to occur at or after ``not_before_min``. No dose is removed or added.
    """

    gate(profiles, demo_mode=demo_mode)
    profile_ids = {profile.id for profile in profiles}
    for (profile_id, index), minute in fixed_doses.items():
        if profile_id not in profile_ids:
            raise ValueError(f"unknown fixed-dose profile: {profile_id}")
        profile = next(item for item in profiles if item.id == profile_id)
        if not 0 <= index < profile.doses_per_day:
            raise ValueError(f"invalid dose index for {profile_id}: {index}")
        if not 0 <= minute < DAY_MIN:
            raise ValueError("fixed dose time must be within the dosing cycle")
    if not 0 <= not_before_min < DAY_MIN:
        raise ValueError("not_before_min must be within the dosing cycle")

    mdl = _Model(profiles, w, slot_exempt=set(fixed_doses))
    mdl.build()
    for profile in profiles:
        for index, variable in enumerate(mdl.t[profile.id]):
            key = (profile.id, index)
            if key in fixed_doses:
                mdl.m.Add(variable == fixed_doses[key])
            else:
                mdl.m.Add(variable >= not_before_min)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10.0
    status = solver.Solve(mdl.m)
    escalations = [
        f"{p.name_en}: {p.fasting_hazard or 'narrow therapeutic index'} "
        f"-> mandatory pharmacist review. HILAL proposes no dose."
        for p in profiles
        if p.escalates
    ]
    warn = demo_stamp(profiles)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        schedule = []
        for profile in profiles:
            for index, variable in enumerate(mdl.t[profile.id]):
                minute = solver.Value(variable)
                schedule.append(
                    Dose(
                        profile_id=profile.id,
                        name_en=profile.name_en,
                        name_ar=profile.name_ar,
                        index=index,
                        t=minute,
                        wall=w.to_wall(minute),
                        rationale=_rationale(profile, minute, w),
                    )
                )
        schedule.sort(key=lambda dose: dose.t)
        referral = bool(escalations)
        return SolveResult(
            feasible=True,
            schedule=schedule,
            escalations=escalations,
            demo_warning=warn,
            status="PHARMACIST_REVIEW_REQUIRED" if referral else "SOLVER_COMPLETE",
            fit_status="TIGHT" if referral else "FITS",
            referral_recommended=referral,
        )

    core_idx = solver.SufficientAssumptionsForInfeasibility()
    lit_index = {literal.Index(): label for label, literal in mdl.lits.items()}
    blocking = sorted({lit_index[index] for index in core_idx if index in lit_index})
    proof = (
        "No schedule satisfies the original reviewed constraints while preserving "
        "the recorded administrations and placing every remaining administration "
        "after the stated current time."
    )
    return SolveResult(
        feasible=False,
        blocking_constraints=blocking,
        proof=proof,
        escalations=escalations,
        demo_warning=warn,
        status="PHARMACIST_REVIEW_REQUIRED",
        fit_status="IMPOSSIBLE",
        referral_recommended=True,
    )
