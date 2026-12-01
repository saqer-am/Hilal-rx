"""
HILAL Rx - the safety gates, as executable tests.

These are enforced SERVER-SIDE. Hiding a button in the UI is not a gate.
"""

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.main import CASES, PROFILES, app
from core.profiles import Profile, Status

c = TestClient(app)
c.headers.update({
    "Authorization": "Bearer "
    + c.post("/api/auth/demo-session", json={"role": "PHARMACIST"}).json()["access_token"]
})

P1 = ["metformin_500_bd", "atorvastatin_20_od", "omeprazole_20_od"]
P3 = P1 + ["gliclazide_mr_od", "demo_tds_oral"]


def mk(ids, demo=True):
    r = c.post("/api/case", json={"medication_ids": ids, "demo_mode": demo})
    assert r.status_code == 200, r.text
    return r.json()


def test_lovable_browser_origin_receives_cors_header():
    response = c.get(
        "/api/cities",
        headers={"Origin": "https://example.lovable.app"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "*"


# ---------------------------------------------------- GATE 1: verification

def test_unverified_profile_is_refused_422():
    r = c.post("/api/case", json={"medication_ids": ["unverified_example"]})
    assert r.status_code == 422
    assert "unverified" in r.text.lower()


def test_production_mode_refuses_demo_profiles():
    r = c.post("/api/case", json={"medication_ids": P1, "demo_mode": False})
    assert r.status_code == 422


def test_source_reviewed_label_profiles_are_solver_eligible():
    for profile_id in (
        "metformin_500_bd",
        "atorvastatin_20_od",
        "gliclazide_mr_od",
        "cefalexin_500_q8h",
        "levothyroxine_100_od",
        "calceos_500_400_bd",
    ):
        profile = PROFILES[profile_id]
        assert profile.status is Status.SOURCE_REVIEWED
        assert profile.solver_eligible is True
        assert profile.source_reviewed_by == "Saqer A.D., MSc"
        assert profile.source_reviewed_at in {"2026-07-14", "2026-07-20"}
        assert profile.verified_by is None
        assert profile.verified_at is None

        r = c.post(
            "/api/case",
            json={"medication_ids": [profile_id], "demo_mode": False},
        )
        assert r.status_code == 200


def test_profile_api_exposes_source_review_and_regimen_provenance():
    profiles = {p["id"]: p for p in c.get("/api/profiles").json()}
    cefalexin = profiles["cefalexin_500_q8h"]
    assert cefalexin["status"] == "SOURCE_REVIEWED"
    assert cefalexin["solver_eligible"] is True
    assert cefalexin["regimen_source"] == "PRESCRIBER_AUTHORISED_INPUT"
    assert cefalexin["source_reviewed_by"] == "Saqer A.D., MSc"
    assert cefalexin["verified_by"] is None
    assert "does not infer or change" in cefalexin["provenance_note"]


def test_verified_status_requires_completed_verifier_metadata():
    try:
        Profile(
            id="invalid_verified_profile",
            name_en="Invalid",
            name_ar="Invalid",
            route="oral",
            doses_per_day=1,
            status=Status.VERIFIED,
        )
    except ValueError as exc:
        assert "VERIFIED requires verified_by and verified_at" in str(exc)
    else:
        raise AssertionError("unsigned VERIFIED profile was accepted")


def test_source_reviewed_status_requires_complete_provenance():
    try:
        Profile(
            id="invalid_source_review",
            name_en="Invalid",
            name_ar="Invalid",
            route="oral",
            doses_per_day=1,
            status=Status.SOURCE_REVIEWED,
        )
    except ValueError as exc:
        assert "SOURCE_REVIEWED requires" in str(exc)
    else:
        raise AssertionError("SOURCE_REVIEWED profile without provenance was accepted")


# --------------------------------- GATE 2: no actionable times before approval

def test_clean_fit_schedule_is_visible_immediately():
    case = mk(P1)
    assert case["schedule"] is not None
    assert case["fit_status"] == "FITS"
    assert case["referral_recommended"] is False
    assert case["advisory"] == "Always confirm timing changes with your pharmacist."


def test_case_and_month_scheduling_responses_carry_fit_contract():
    advisory = "Always confirm timing changes with your pharmacist."
    legacy_month = c.post(
        "/api/month",
        json={
            "city": "Riyadh",
            "start_date": "2027-02-07",
            "days": 2,
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": False,
        },
    )
    calendar_month = c.post(
        "/api/month/solve",
        json={
            "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
            "start_date": "2027-02-07",
            "days": 2,
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": False,
        },
    )
    for response in (legacy_month, calendar_month):
        assert response.status_code == 200, response.text
        out = response.json()
        assert out["fit_status"] == "FITS"
        assert out["referral_recommended"] is False
        assert out["advisory"] == advisory


def test_pharmacist_sees_the_schedule():
    case = mk(P1)
    tok = c.post(f"/api/case/{case['case_id']}/refer").json()["review_url"].split("/")[-1]
    view = c.get(f"/api/review/{tok}").json()
    assert view["schedule"] is not None


# ------------------------------------ GATE 3: reminders require approval

def test_reminders_blocked_without_approval():
    case = mk(P1)
    r = c.post(f"/api/case/{case['case_id']}/reminders")
    assert r.status_code == 403
    assert "approval" in r.text.lower()


def test_reminders_allowed_after_approval():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    c.post(f"/api/review/{tok}/approve", json={"note": "ok"})
    r = c.post(f"/api/case/{cid}/reminders")
    assert r.status_code == 200
    assert r.json()["status"] == "CALENDAR_REMINDERS_CREATED"


# ------------------------------------ GATE 4: rescue must be pre-approved

def test_rescue_must_come_from_the_approved_database():
    case = mk(P3)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    r = c.post(f"/api/review/{tok}/select-rescue",
               json={"rescue_id": "something_the_llm_made_up"})
    assert r.status_code == 422


def test_pharmacist_selected_rescue_re_solves_to_feasible():
    case = mk(P3)
    assert case["feasible"] is False
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    out = c.post(f"/api/review/{tok}/select-rescue",
                 json={"rescue_id": "demo_od_rescue"}).json()
    assert out["feasible"] is True
    assert out["status"] == "REVISED"


# ------------------------------------ GATE 5: token hygiene

def test_bad_token_rejected():
    assert c.get("/api/review/not-a-real-token").status_code == 403


def test_token_is_single_use():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    assert c.post(f"/api/review/{tok}/approve", json={}).status_code == 200
    assert c.post(f"/api/review/{tok}/approve", json={}).status_code == 403


def test_decision_endpoints_accept_empty_body():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    assert c.post(f"/api/review/{tok}/approve").status_code == 200


def test_token_expiry_is_enforced_before_review_view():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    CASES[cid]["review"]["expires_at"] = "2000-01-01T00:00:00+00:00"
    assert c.get(f"/api/review/{tok}").status_code == 403


def test_expired_token_cannot_apply_decision():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    CASES[cid]["review"]["expires_at"] = "2000-01-01T00:00:00+00:00"
    assert c.post(f"/api/review/{tok}/approve").status_code == 403
    assert CASES[cid]["status"] == "PHARMACIST_REVIEW_REQUIRED"


# ------------------------------------ GATE 6: audit trail

def test_every_action_is_audited():
    case = mk(P1)
    cid = case["case_id"]
    tok = c.post(f"/api/case/{cid}/refer").json()["review_url"].split("/")[-1]
    c.post(f"/api/review/{tok}/approve", json={})
    c.post(f"/api/case/{cid}/reminders")
    trail = c.get(f"/api/case/{cid}/audit").json()
    actions = [a["action"] for a in trail]
    assert "SOLVED" in actions
    assert "REFERRED" in actions
    assert "APPROVED" in actions
    assert "REMINDERS_CREATED" in actions


# ------------------------------------ UNSAT still reaches the pharmacist

def test_unsat_case_still_shows_proof_to_patient():
    case = mk(P3)
    assert case["feasible"] is False
    assert "IMPOSSIBLE" in case["proof"]
    assert case["schedule"] is None      # still no actionable times
