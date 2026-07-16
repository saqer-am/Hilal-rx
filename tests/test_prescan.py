"""
HILAL Rx - the pre-Ramadan consultation.

The window DRIFTS, so a single-day override does not fix the month. The
pharmacist must decide ONCE, BEFORE the fast, with the arithmetic in front of
them - not on day 15 at 4am with the patient already fasting.
"""
import sys
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.main import app
from core.adhan import Calibration
from core.month import solve_month
from core.override import apply_overrides, provenance
from core.prescan import prescan
from core.profiles import UnverifiedProfileError, load_profiles

P = load_profiles()
RIYADH = Calibration(city="Riyadh", method="UmmAlQura")
START = date(2027, 2, 7)
PH = "S. Alsaqer MPharm"
client = TestClient(app)
client.headers.update({
    "Authorization": "Bearer "
    + client.post("/api/auth/demo-session", json={"role": "PHARMACIST"}).json()["access_token"]
})

BREAKS = ["metformin_500_bd", "gliclazide_mr_od", "demo_tds_tight"]
FINE = ["metformin_500_bd", "atorvastatin_20_od"]


def meds(ids):
    return [P[i] for i in ids]


def test_a_clean_regimen_needs_no_relaxation():
    s = prescan(meds(FINE), RIYADH, START, 29, demo_mode=True)
    assert s.clean
    assert s.requirements == []


def test_a_breaking_regimen_is_detected_before_the_fast():
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    assert not s.clean
    assert s.feasible_days == 14
    assert s.first_failure_day == 15


def test_the_binding_day_is_the_TIGHTEST_day_not_the_first_failure():
    """
    THE WHOLE POINT. Fixing day 15 does NOT fix day 29, which is tighter.
    The requirement must be computed against the tightest day of the fast.
    """
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    assert s.tightest_day == 29
    assert s.first_failure_day == 15
    assert s.tightest_day != s.first_failure_day
    assert all(r.binding_day == s.tightest_day for r in s.requirements)


def test_it_computes_the_MINIMUM_relaxation_not_an_arbitrary_one():
    """The pharmacist should not have to guess '11h45?'. HILAL tells them."""
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    r = s.requirements[0]
    assert r.field_name == "max_interval_min"
    assert r.required > r.current
    assert r.delta > 0

    # one minute LESS must NOT cover the month - i.e. it really is the minimum
    from core.override import Override

    just_short = [Override(r.profile_id, r.field_name, r.required - 1,
                           "probe", "probe")]
    m = solve_month(apply_overrides(meds(BREAKS), just_short), RIYADH, START, 29,
                    demo_mode=True)
    assert not m.all_feasible, "the reported value is not actually the minimum"


def test_accepting_the_requirement_covers_EVERY_day():
    """One decision, made once, before the fast. All 29 days."""
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    ovs = [r.to_override(PH, "trough acceptable for this patient")
           for r in s.requirements]
    m = solve_month(apply_overrides(meds(BREAKS), ovs), RIYADH, START, 29,
                    demo_mode=True)
    assert m.all_feasible
    assert sum(1 for d in m.days if d.feasible) == 29


def test_the_resulting_schedule_never_pretends_to_be_clean():
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    ovs = [r.to_override(PH, "trough acceptable") for r in s.requirements]
    apply_overrides(meds(BREAKS), ovs)
    p = provenance(ovs, None)
    assert p["clean"] is False
    assert p["kind"] == "APPROVED_WITH_OVERRIDE"
    assert PH in p["banner"]


def test_prescan_states_it_is_not_a_recommendation():
    s = prescan(meds(BREAKS), RIYADH, START, 29, demo_mode=True)
    txt = s.summary()
    assert "not a recommendation" in txt.lower()
    assert "pharmacist decides" in txt.lower()


def test_prescan_honours_the_verification_gate():
    with pytest.raises(UnverifiedProfileError):
        prescan(meds(["unverified_example"]), RIYADH, START, 5, demo_mode=True)


# ------------------------------------------------------------- API endpoints

def _api_body(ids=None):
    return {
        "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
        "start_date": START.isoformat(),
        "days": 29,
        "medication_ids": ids or BREAKS,
        "demo_mode": True,
    }


def test_prescan_endpoint_reports_minimum_month_requirement():
    r = client.post("/api/prescan", json=_api_body())
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["clean"] is False
    assert out["feasible_days"] == 14
    assert out["first_failure_day"] == 15
    assert out["tightest_day"] == 29
    assert out["requirements"][0]["field_name"] == "max_interval_min"
    assert out["requirements"][0]["required_min"] == 794
    assert "NOT a recommendation" in out["notice"]
    assert out["fit_status"] == "TIGHT"
    assert out["referral_recommended"] is True
    assert out["advisory"] == "Always confirm timing changes with your pharmacist."


def test_prescan_accept_endpoint_covers_the_whole_fast():
    r = client.post(
        "/api/prescan/accept",
        json={
            **_api_body(),
            "pharmacist": PH,
            "reason": "trough acceptable for this patient",
        },
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "APPROVED_WITH_OVERRIDE"
    assert out["clean"] is False
    assert out["all_feasible"] is True
    assert out["feasible_days"] == 29
    assert "770 -> 794" in out["changes"][0]
    assert out["fit_status"] == "FITS"
    assert out["advisory"] == "Always confirm timing changes with your pharmacist."


def test_prescan_accept_uses_authenticated_pharmacist_not_body_name():
    r = client.post(
        "/api/prescan/accept",
        json={
            **_api_body(),
            "pharmacist": "",
            "reason": "trough acceptable",
        },
    )
    assert r.status_code == 200
    assert r.json()["reviewer"] == "Dr Mariam Al-Harbi MPharm"
