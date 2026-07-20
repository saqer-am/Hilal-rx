"""
HILAL Rx - Phase 0 test suite.

These are the acceptance criteria, as executable tests. If these are green,
Phase 0 is done and you walk into Day 1 with the hard part behind you.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.fixtures import get_window, windows
from core.profiles import (
    Status,
    UnverifiedProfileError,
    load_profiles,
)
from core.solve import solve
from core.window import build_window

# PRELOADED fixtures - never hit a live API during a demo.
IFTAR = windows()["riyadh_ramadan"]["iftar"]
SUHOOR_END = windows()["riyadh_ramadan"]["suhoor_end"]

P = load_profiles()


def W():
    return get_window("riyadh_ramadan")


def pick(*ids):
    return [P[i] for i in ids]


# ---------------------------------------------------------------- the window

def test_window_wraps_midnight():
    w = W()
    # 18:12 -> 05:04 next day = 10h52m eating, 13h08m fast
    assert w.eating_window_min == 652
    assert w.fast_duration_min == 1440 - 652
    assert w.eating_window_min + w.fast_duration_min == 1440


def test_window_meal_anchors():
    w = W()
    assert w.iftar_meal_start == 0
    assert w.suhoor_meal_end == w.eating_window_min


def test_window_wall_clock_roundtrip():
    w = W()
    assert w.to_wall(0) == "18:12"
    assert w.to_wall(w.eating_window_min) == "05:04"


def test_degenerate_window_rejected():
    with pytest.raises(ValueError):
        build_window("18:00", "18:00")


# ------------------------------------------------------------------ the gate

def test_gate_blocks_unverified_profile():
    """CRITERION: unverified rules ALWAYS escalate. Solver refuses."""
    with pytest.raises(UnverifiedProfileError):
        solve(pick("unverified_example"), W(), demo_mode=True)


def test_gate_blocks_demo_profiles_in_production_mode():
    """CRITERION: synthetic demo rules still cannot solve in production."""
    with pytest.raises(UnverifiedProfileError):
        solve(pick("omeprazole_20_od"), W(), demo_mode=False)


def test_source_reviewed_profiles_solve_in_production_mode():
    for profile_id in (
        "metformin_500_bd",
        "atorvastatin_20_od",
        "gliclazide_mr_od",
        "cefalexin_500_q8h",
        "levothyroxine_100_od",
        "calceos_500_400_bd",
    ):
        result = solve(pick(profile_id), W(), demo_mode=False)
        assert result.fit_status in {"FITS", "TIGHT", "IMPOSSIBLE"}


def test_levothyroxine_and_calcium_are_spaced_as_a_regimen():
    w = W()
    result = solve(
        pick("levothyroxine_100_od", "calceos_500_400_bd"),
        w,
        demo_mode=False,
    )
    assert result.feasible is True

    levothyroxine = next(
        dose for dose in result.schedule if dose.profile_id == "levothyroxine_100_od"
    )
    calcium = [
        dose for dose in result.schedule if dose.profile_id == "calceos_500_400_bd"
    ]
    assert len(calcium) == 2
    assert all(abs(levothyroxine.t - dose.t) >= 240 for dose in calcium)
    assert "calcium salt medicines" in levothyroxine.rationale


def test_interaction_pair_can_fail_when_each_product_alone_fits():
    short_window = build_window("22:00", "01:00")
    for profile_id in ("levothyroxine_100_od", "calceos_500_400_bd"):
        assert solve(pick(profile_id), short_window, demo_mode=False).feasible is True

    pair = solve(
        pick("levothyroxine_100_od", "calceos_500_400_bd"),
        short_window,
        demo_mode=False,
    )
    assert pair.feasible is False
    assert any(label.startswith("SPACING::") for label in pair.blocking_constraints)
    assert "Required separation from an interacting medicine" in pair.proof


def test_demo_output_is_stamped_unverified():
    r = solve(pick("omeprazole_20_od"), W(), demo_mode=True)
    assert r.demo_warning is not None
    assert "not clinically verified" in r.demo_warning.lower()


def test_solver_never_returns_approved():
    """CRITERION: only a pharmacist approves. The solver cannot."""
    r = solve(pick("metformin_500_bd"), W(), demo_mode=True)
    assert r.status != "APPROVED"


# ------------------------------------------------------- PATIENT 1: feasible

def test_patient1_feasible():
    r = solve(
        pick("metformin_500_bd", "atorvastatin_20_od", "omeprazole_20_od"),
        W(),
        demo_mode=True,
    )
    assert r.feasible
    assert len(r.schedule) == 4          # 2 + 1 + 1
    assert r.status == "SOLVER_COMPLETE"


def test_patient1_no_oral_dose_during_the_fast():
    """CRITERION: no oral dose is EVER scheduled during fasting hours."""
    w = W()
    r = solve(
        pick("metformin_500_bd", "atorvastatin_20_od", "omeprazole_20_od"),
        w,
        demo_mode=True,
    )
    for d in r.schedule:
        assert 0 <= d.t <= w.eating_window_min, f"{d.name_en} at t={d.t} is in the fast"


def test_patient1_every_dose_has_a_rationale():
    """CRITERION: explainability. Every placement must justify itself."""
    r = solve(
        pick("metformin_500_bd", "atorvastatin_20_od", "omeprazole_20_od"),
        W(),
        demo_mode=True,
    )
    assert all(d.rationale for d in r.schedule)


# --------------------------------------------- PATIENT 2: clinically sensitive

def test_patient2_gliclazide_is_with_a_meal_without_forced_iftar_claim():
    """
    The exact-product SmPC says breakfast, not iftar. HILAL enforces the
    source-reviewed meal requirement and flags fasting risk for referral; it
    does not encode a synthetic iftar adaptation as a label fact.
    """
    w = W()
    r = solve(
        pick("metformin_500_bd", "atorvastatin_20_od",
             "omeprazole_20_od", "gliclazide_mr_od"),
        w,
        demo_mode=True,
    )
    assert r.feasible
    glic = [d for d in r.schedule if d.profile_id == "gliclazide_mr_od"]
    assert len(glic) == 1
    assert (
        w.iftar_meal_start <= glic[0].t <= w.iftar_meal_end
        or w.suhoor_meal_start <= glic[0].t <= w.suhoor_meal_end
    )
    assert r.fit_status == "TIGHT"
    assert r.referral_recommended is True


def test_patient2_forces_pharmacist_escalation():
    """CRITERION: hypoglycaemia-relevant medicine -> mandatory review."""
    r = solve(
        pick("metformin_500_bd", "gliclazide_mr_od"), W(), demo_mode=True
    )
    assert r.escalations
    assert any("hypoglycaemia" in e for e in r.escalations)


def test_no_dose_amount_is_ever_generated():
    """CRITERION: HILAL schedules TIMES, never DOSES."""
    r = solve(pick("gliclazide_mr_od"), W(), demo_mode=True)
    for d in r.schedule:
        assert not hasattr(d, "dose_mg")
        assert not hasattr(d, "amount")


# --------------------------------------- PATIENT 3: PROVABLE INFEASIBILITY

def test_patient3_is_unsat():
    """THE MONEY SHOT. 3 doses x 6h min spacing = 12h > the eating window."""
    r = solve(pick("demo_tds_oral"), W(), demo_mode=True)
    assert not r.feasible
    assert r.status == "PHARMACIST_REVIEW_REQUIRED"
    assert r.fit_status == "IMPOSSIBLE"
    assert r.referral_recommended is True


def test_every_solver_outcome_has_standing_advisory():
    feasible = solve(pick("metformin_500_bd"), W(), demo_mode=False)
    impossible = solve(pick("demo_tds_oral"), W(), demo_mode=True)
    for result in (feasible, impossible):
        assert result.advisory == "Always confirm timing changes with your pharmacist."


def test_patient3_returns_blocking_constraints():
    r = solve(pick("demo_tds_oral"), W(), demo_mode=True)
    assert r.blocking_constraints
    kinds = {b.partition("::")[0] for b in r.blocking_constraints}
    assert "IN_WINDOW" in kinds


def test_patient3_proof_is_arithmetic():
    """
    CRITERION: the proof rests on ARITHMETIC ALONE, never on a clinical claim.
    No pharmacist can dispute subtraction.
    """
    r = solve(pick("demo_tds_oral"), W(), demo_mode=True)
    assert "NO REVIEWABLE SCHEDULE FOUND" in r.proof
    assert "IMPOSSIBLE" in r.proof
    assert "Proof:" in r.proof
    assert "HILAL does not propose a clinical change" in r.proof


def test_patient3_longer_fast_is_still_unsat():
    """Robustness: the 15h-fast fixture must also fail, and more decisively."""
    w = get_window("long_fast_stress")   # 9h window, 15h fast
    r = solve(pick("demo_tds_oral"), w, demo_mode=True)
    assert not r.feasible


# ------------------------------------------------ THE RESCUE: pharmacist picks

def test_rescue_re_solve_becomes_feasible():
    """
    Pharmacist SELECTS a pre-approved alternative. Solver re-runs. It fits.
    HILAL did not generate the rescue - it was chosen from the curated database.
    """
    unsat = solve(pick("demo_tds_oral"), W(), demo_mode=True)
    assert not unsat.feasible

    resolved = solve(pick("demo_od_rescue"), W(), demo_mode=True)
    assert resolved.feasible
    assert len(resolved.schedule) == 1


def test_full_patient3_journey():
    """End to end: 6-drug regimen -> UNSAT -> rescue swap -> feasible."""
    base = ["metformin_500_bd", "atorvastatin_20_od",
            "omeprazole_20_od", "gliclazide_mr_od"]

    before = solve(pick(*base, "demo_tds_oral"), W(), demo_mode=True)
    assert not before.feasible

    after = solve(pick(*base, "demo_od_rescue"), W(), demo_mode=True)
    assert after.feasible
    assert after.escalations          # gliclazide still escalates. Correctly.


# ------------------------------------------------------------ fixture integrity

def test_fixtures_load_and_match_expectations():
    """The demo fixtures must actually be wired in, not decorative."""
    from core.fixtures import get_patient, patients

    assert {
        "patient_1_feasible", "patient_2_sensitive",
        "patient_3_unsat", "patient_4_drift",
    } <= set(patients())
    p3 = get_patient("patient_3_unsat")
    assert p3["rescue_id"] == "demo_od_rescue"

    w = W()
    assert solve(pick(*get_patient("patient_1_feasible")["medication_ids"]),
                 w, demo_mode=True).feasible
    assert not solve(pick(*p3["medication_ids"]), w, demo_mode=True).feasible


def test_long_fast_window_fixture():
    w = get_window("long_fast_stress")
    assert w.eating_window_min == 540      # 9 h
    assert w.fast_duration_min == 900      # 15 h
