"""Prayer times, elapsed fasting and eating windows, and monthly feasibility."""

import socket
import sys
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.adhan import (
    CITIES,
    Calibration,
    day_window,
    drift,
    month_windows,
)
from core.month import solve_month
from core.profiles import UnverifiedProfileError, load_profiles
from core.window import hhmm_to_min

P = load_profiles()
RAMADAN_2027 = date(2027, 2, 7)  # Approximate start for the test period
SUMMER = date(2027, 7, 15)


def pick(*ids):
    return [P[i] for i in ids]


def test_engine_is_offline(monkeypatch):
    def reject_network(*args, **kwargs):
        pytest.fail("Prayer time calculation attempted network access")

    monkeypatch.setattr(socket, "getaddrinfo", reject_network)
    monkeypatch.setattr(socket.socket, "connect", reject_network)
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
    assert dw.window.eating_window_min > 0


def test_cycle_includes_the_fast_and_the_following_eating_window():
    """Daily changes in Fajr affect the interval between successive dawns."""
    riyadh = day_window(Calibration(city="Riyadh"), RAMADAN_2027).window
    assert riyadh.cycle_min == riyadh.fast_duration_min + riyadh.eating_window_min
    assert abs(riyadh.cycle_min - 1440) <= 5

    london = day_window(Calibration(city="London", method="MWL"), RAMADAN_2027).window
    assert abs(london.cycle_min - 1440) <= 10


@pytest.mark.parametrize(
    "transition, hours",
    [(date(2027, 3, 28), 23), (date(2027, 10, 31), 25)],
    ids=["spring-forward", "autumn-back"],
)
def test_fixed_local_times_span_the_clock_change(monkeypatch, transition, hours):
    """An early fixed dawn puts the clock change inside the fasting interval."""
    london = ZoneInfo("Europe/London")

    def fixed_times(coords, day, calculation_method):
        return SimpleNamespace(
            fajr=day.replace(hour=0, minute=30, tzinfo=london),
            maghrib=day.replace(hour=18, tzinfo=london),
        )

    monkeypatch.setattr("core.adhan.PrayerTimes", fixed_times)
    w = day_window(Calibration(city="London", method="MWL"), transition).window
    assert w.cycle_min == hours * 60
    assert w.eating_window_min == 6 * 60 + 30
    assert w.fast_duration_min == hours * 60 - (6 * 60 + 30)
    assert w.to_wall(w.eating_window_min) == "00:30"


@pytest.mark.parametrize(
    "start, hours, before, after",
    [
        (date(2027, 3, 27), 23, "00:59", "02:00"),
        (date(2027, 10, 30), 25, "01:59", "01:00"),
    ],
    ids=["spring-forward", "autumn-back"],
)
def test_london_eating_window_spans_the_clock_change(start, hours, before, after):
    """Local Fajr shifts with both the season and the UTC offset."""
    cal = Calibration(city="London", method="MWL")
    day = day_window(cal, start)
    tomorrow = day_window(cal, start + timedelta(days=1))
    w = day.window
    next_fajr = hhmm_to_min(tomorrow.fajr)
    assert w.eating_window_min == hours * 60 - hhmm_to_min(day.maghrib) + next_fajr
    assert w.cycle_min == hours * 60 - hhmm_to_min(day.fajr) + next_fajr
    last_minute = 24 * 60 - hhmm_to_min(day.maghrib) + hhmm_to_min(before)
    assert w.to_wall(last_minute) == before
    assert w.to_wall(last_minute + 1) == after
    assert w.to_wall(w.eating_window_min) == tomorrow.fajr


def test_window_runs_maghrib_to_next_fajr():
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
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


def test_offsets_shift_the_window():
    """A later Maghrib shortens the eating window by the same offset."""
    base = day_window(Calibration(city="London", method="MWL"), RAMADAN_2027)
    later = day_window(
        Calibration(city="London", method="MWL", maghrib_offset_min=10),
        RAMADAN_2027,
    )
    assert later.window.eating_window_min == base.window.eating_window_min - 10


def test_calculation_method_affects_window_length():
    a = day_window(Calibration(city="London", method="MWL"), RAMADAN_2027)
    b = day_window(Calibration(city="London", method="ISNA"), RAMADAN_2027)
    assert a.window.eating_window_min != b.window.eating_window_min


def test_high_latitude_summer_is_computed_and_flagged():
    """A short but usable window should still carry the extreme fast warning."""
    dw = day_window(Calibration(city="Stockholm", method="MWL"), SUMMER)
    assert dw.extreme
    assert dw.window.fast_duration_min > 19 * 60
    assert dw.window.eating_window_min < 5 * 60
    assert "EXTREME FAST" in dw.warning


def test_extreme_window_makes_ordinary_regimens_impossible():
    """A 3 h eating window cannot hold a prescribed every-8-hours regimen."""
    m = solve_month(
        pick("cefalexin_500_q8h"),
        Calibration(city="Stockholm", method="MWL"),
        SUMMER,
        3,
        demo_mode=False,
    )
    assert m.all_infeasible


def test_normal_window_is_not_flagged_extreme():
    dw = day_window(Calibration(city="Riyadh"), RAMADAN_2027)
    assert not dw.extreme
    assert dw.warning is None


def test_window_shrinks_across_ramadan():
    d = drift(Calibration(city="Riyadh"), RAMADAN_2027, 29)
    assert d["shrinks_by_min"] > 20
    assert (
        d["last"].window.eating_window_min < d["first"].window.eating_window_min
    )


def test_month_windows_reports_all_computed_days():
    ws, skipped = month_windows(Calibration(city="Riyadh"), RAMADAN_2027, 29)
    assert len(ws) == 29
    assert skipped == []


def test_month_windows_reports_skipped_days():
    """A missing window needs a dated explanation for the reviewer."""
    cal = Calibration(city="Riyadh", maghrib_offset_min=12 * 60)
    windows, skipped = month_windows(cal, RAMADAN_2027, 1)
    assert windows == []
    assert len(skipped) == 1
    assert skipped[0]["date"] == RAMADAN_2027.isoformat()
    assert "computed eating window" in skipped[0]["reason"]


def test_regimen_breaks_part_way_through_the_fast():
    """The synthetic regimen fits initially, then fails as the window narrows."""
    m = solve_month(
        pick("metformin_500_bd", "gliclazide_mr_od", "demo_tds_tight"),
        Calibration(city="Riyadh"),
        RAMADAN_2027,
        29,
        demo_mode=True,
    )
    assert not m.all_feasible
    assert not m.all_infeasible

    f = m.first_failure
    assert f is not None
    assert 2 <= f.day_index <= 28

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
    assert t.day_index > 20


def test_month_solve_refuses_unverified_profiles():
    with pytest.raises(UnverifiedProfileError):
        solve_month(
            pick("unverified_example"), Calibration(city="Riyadh"),
            RAMADAN_2027, 5, demo_mode=True,
        )


def test_month_solve_refuses_demo_profiles_in_production_mode():
    with pytest.raises(UnverifiedProfileError):
        solve_month(
            pick("omeprazole_20_od"), Calibration(city="Riyadh"),
            RAMADAN_2027, 5, demo_mode=False,
        )
