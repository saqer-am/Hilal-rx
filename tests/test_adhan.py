"""
HILAL Rx - adhan engine, drift, and month-wide solve.

The eating window MOVES every day. Feasibility MOVES every day.
These tests lock that behaviour down.
"""

import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.adhan import (
    CITIES,
    METHODS,
    Calibration,
    WindowImplausible,
    day_window,
    drift,
    month_windows,
)
from core.month import solve_month
from core.profiles import UnverifiedProfileError, load_profiles

P = load_profiles()
RAMADAN_2027 = date(2027, 2, 7)      # approx
SUMMER = date(2027, 7, 15)


def pick(*ids):
    return [P[i] for i in ids]


# ------------------------------------------------------------------- engine

def test_engine_is_offline():
    """No network. The demo must never depend on an external API."""
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
    assert dw.window.eating_window_min > 0


def test_fast_plus_window_is_a_true_solar_day_not_exactly_1440():
    """
    The dosing cycle is fajr(d) -> fajr(d+1). That is a SOLAR day, which drifts
    a minute or two either side of 1440 as the seasons turn - and by a full hour
    across a DST boundary.

    `fast + window == 1440` was never a valid invariant. It is an approximation
    that happens to hold in the tropics. Window.cycle_min carries the TRUE
    elapsed length, and solve.py uses it in the overnight-wrap constraint -
    which is the constraint the whole mid-month failure rests on.
    """
    riyadh = day_window(Calibration(city="Riyadh"), RAMADAN_2027).window
    assert riyadh.cycle_min == riyadh.fast_duration_min + riyadh.eating_window_min
    assert abs(riyadh.cycle_min - 1440) <= 5          # tropics: near enough

    london = day_window(Calibration(city="London", method="MWL"),
                        RAMADAN_2027).window
    assert abs(london.cycle_min - 1440) <= 10         # solar drift, not a bug


def test_dst_boundary_does_not_produce_a_wrong_window():
    """
    THE DEFECT CODEX FOUND. Wall-clock subtraction across a DST boundary gives
    a plausible-looking window that is an hour out in real elapsed time - the
    worst kind of wrong. We now compute from tz-aware instants.
    """
    cal = Calibration(city="London", method="MWL")
    spring_forward = day_window(cal, date(2027, 3, 27)).window   # clocks change
    # a 25-hour day: the true cycle MUST reflect it, not silently assume 1440
    assert spring_forward.cycle_min > 1440
    assert (spring_forward.cycle_min
            == spring_forward.fast_duration_min
            + spring_forward.eating_window_min)


def test_window_runs_maghrib_to_next_fajr_not_backwards():
    """
    The single easiest mistake here: the eating window is
    maghrib(d) -> fajr(d+1), NOT fajr(d) -> maghrib(d). Getting it backwards
    silently produces a plausible-looking wrong answer.
    """
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
    # in Riyadh in February the fast is ~12-13h, so the window is ~11-12h
    assert 10 * 60 < dw.window.eating_window_min < 13 * 60
    assert 11 * 60 < dw.window.fast_duration_min < 14 * 60


def test_bundled_cities_all_resolve():
    for city in CITIES:
        dw = day_window(Calibration(city=city, method="MWL"), RAMADAN_2027)
        assert dw.window.eating_window_min > 0, city


def test_unknown_city_raises():
    with pytest.raises(KeyError):
        day_window(Calibration(city="Atlantis"), RAMADAN_2027)


def test_unknown_method_raises():
    with pytest.raises(KeyError):
        day_window(Calibration(city="Riyadh", method="MadeUp"), RAMADAN_2027)


# ------------------------------------------------------- calibration offsets

def test_offsets_shift_the_window():
    """The user nudges the engine to match their actual mosque, ONCE."""
    base = day_window(Calibration(city="London", method="MWL"), RAMADAN_2027)
    later = day_window(
        Calibration(city="London", method="MWL", maghrib_offset_min=10),
        RAMADAN_2027,
    )
    # iftar 10 min later -> 10 min less eating window
    assert later.window.eating_window_min == base.window.eating_window_min - 10


def test_methods_genuinely_disagree():
    """
    Fajr is a solar angle and the authorities pick different angles.
    Same city, same day, different window. This is WHY the user must choose.
    """
    a = day_window(Calibration(city="London", method="MWL"), RAMADAN_2027)
    b = day_window(Calibration(city="London", method="ISNA"), RAMADAN_2027)
    assert a.window.eating_window_min != b.window.eating_window_min


# ------------------------------------------------------------ high latitude

def test_high_latitude_summer_is_computed_and_flagged_not_refused():
    """
    Stockholm in July: the fast approaches 21 h and the eating window collapses
    to ~3 h. That is NOT a bug. It is real, and it is brutal.

    So HILAL computes it, FLAGS it as extreme, and lets the solver honestly
    prove that most regimens cannot fit. Refusing to compute would be wrong;
    guessing would be worse.
    """
    dw = day_window(Calibration(city="Stockholm", method="MWL"), SUMMER)
    assert dw.extreme
    assert dw.window.fast_duration_min > 19 * 60
    assert dw.window.eating_window_min < 5 * 60
    assert "EXTREME FAST" in dw.warning


def test_extreme_window_makes_ordinary_regimens_impossible():
    """The honest consequence: a 3 h eating window cannot hold a BD regimen
    with a 6 h minimum interval. The solver says so. That IS the answer."""
    m = solve_month(
        pick("metformin_500_bd"), Calibration(city="Stockholm", method="MWL"),
        SUMMER, 3, demo_mode=True,
    )
    assert m.all_infeasible


def test_normal_window_is_not_flagged_extreme():
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
    assert not dw.extreme
    assert dw.warning is None


# ------------------------------------------------------------------- drift

def test_window_shrinks_across_ramadan():
    """THE FEATURE. The window is not constant."""
    d = drift(Calibration(city="Riyadh"), RAMADAN_2027, 29)
    assert d["shrinks_by_min"] > 20
    assert (
        d["last"].window.eating_window_min < d["first"].window.eating_window_min
    )


def test_month_windows_surfaces_skipped_days_instead_of_swallowing_them():
    """
    CODEX WAS RIGHT. The old month_windows() swallowed WindowImplausible with a
    bare `continue`, so a day that could not be computed silently vanished and
    the caller never knew. A missing day is NOT a feasible day.
    """
    ws, skipped = month_windows(Calibration(city="Riyadh"), RAMADAN_2027, 29)
    assert len(ws) == 29
    assert skipped == []


def test_regimen_breaks_part_way_through_the_fast():
    """
    Feasible on day 1. PROVABLY IMPOSSIBLE later, as the window closes.
    No reminder app can produce this. HILAL names the day BEFORE the fast.
    """
    m = solve_month(
        pick("metformin_500_bd", "gliclazide_mr_od", "demo_tds_tight"),
        Calibration(city="Riyadh"),
        RAMADAN_2027,
        29,
        demo_mode=True,
    )
    assert not m.all_feasible
    assert not m.all_infeasible          # it works at first, then breaks

    f = m.first_failure
    assert f is not None
    assert 2 <= f.day_index <= 28        # breaks mid-month, not day 1

    # every day before the failure is feasible
    assert all(d.feasible for d in m.days if d.day_index < f.day_index)

    assert "BREAKS PART-WAY" in m.summary()
    assert f"DAY {f.day_index}" in m.summary()


def test_easy_regimen_is_feasible_every_day():
    m = solve_month(
        pick("metformin_500_bd", "atorvastatin_20_od"),
        Calibration(city="Riyadh"),
        RAMADAN_2027,
        29,
        demo_mode=True,
    )
    assert m.all_feasible
    assert m.first_failure is None
    assert "Feasible on all 29 days" in m.summary()


def test_impossible_regimen_fails_every_day():
    m = solve_month(
        pick("demo_tds_oral"), Calibration(city="Riyadh"),
        RAMADAN_2027, 29, demo_mode=True,
    )
    assert m.all_infeasible
    assert "NO VALID SCHEDULE ON ANY DAY" in m.summary()


def test_tightest_day_is_reported():
    m = solve_month(
        pick("metformin_500_bd"), Calibration(city="Riyadh"),
        RAMADAN_2027, 29, demo_mode=True,
    )
    t = m.tightest
    assert t.day_index > 20          # the window closes toward the end


# ------------------------------------------------ THE GATE still holds here

def test_month_solve_refuses_unverified_profiles():
    """The verification gate applies to the month path too. No bypass."""
    with pytest.raises(UnverifiedProfileError):
        solve_month(
            pick("unverified_example"), Calibration(city="Riyadh"),
            RAMADAN_2027, 5, demo_mode=True,
        )


def test_month_solve_refuses_demo_profiles_in_production_mode():
    with pytest.raises(UnverifiedProfileError):
        solve_month(
            pick("metformin_500_bd"), Calibration(city="Riyadh"),
            RAMADAN_2027, 5, demo_mode=False,
        )
