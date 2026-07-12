"""
HILAL Rx - the safety gates, as executable tests.

These are enforced SERVER-SIDE. Hiding a button in the UI is not a gate.
"""

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.main import CASES, app

c = TestClient(app)

P1 = ["metformin_500_bd", "atorvastatin_20_od", "omeprazole_20_od"]
P3 = P1 + ["gliclazide_mr_od", "demo_tds_oral"]


def mk(ids, demo=True):
    r = c.post("/api/case", json={"medication_ids": ids, "demo_mode": demo})
    assert r.status_code == 200, r.text
    return r.json()


# ---------------------------------------------------- GATE 1: verification

def test_unverified_profile_is_refused_422():
    r = c.post("/api/case", json={"medication_ids": ["unverified_example"]})
    assert r.status_code == 422
    assert "unverified" in r.text.lower()


def test_production_mode_refuses_demo_profiles():
    r = c.post("/api/case", json={"medication_ids": P1, "demo_mode": False})
    assert r.status_code == 422


def test_profiles_expose_constraints_for_lovable():
    r = c.get("/api/profiles")
    assert r.status_code == 200
    profiles = r.json()
    metformin = next(p for p in profiles if p["id"] == "metformin_500_bd")
    assert metformin["constraint_summary"]
    assert metformin["source_document"]
    assert metformin["status"] == "DEMO_SYNTHETIC"


def test_windows_and_demo_patients_are_exposed():
    assert "riyadh_ramadan" in c.get("/api/windows").json()
    patients = c.get("/api/demo/patients").json()
    assert "patient_3_unsat" in patients
    assert patients["patient_3_unsat"]["medications"]


def test_demo_patient_endpoint_can_create_case():
    r = c.post("/api/demo/patients/patient_3_unsat/case")
    assert r.status_code == 200
    out = r.json()
    assert out["city"] == "London"
    assert out["window_key"] == "long_fast_stress"
    assert out["feasible"] is False
    assert "IMPOSSIBLE" in out["proof"]


def test_case_accepts_window_fixture_key():
    r = c.post(
        "/api/case",
        json={"window_key": "long_fast_stress", "medication_ids": P1},
    )
    assert r.status_code == 200
    out = r.json()
    assert out["window_key"] == "long_fast_stress"
    assert out["city"] == "London"


def test_auto_refer_for_n8n_returns_review_url():
    r = c.post(
        "/api/case",
        json={"medication_ids": P1, "auto_refer": True},
    )
    assert r.status_code == 200
    out = r.json()
    assert out["status"] == "PHARMACIST_REVIEW_REQUIRED"
    assert out["review_url"].startswith("/review/")
    assert out["schedule"] is None

    reminders = c.post(f"/api/case/{out['case_id']}/reminders")
    assert reminders.status_code == 403


# --------------------------------- GATE 2: no actionable times before approval

def test_patient_sees_no_schedule_before_approval():
    case = mk(P1)
    assert case["schedule"] is None
    assert "NOT APPROVED" in case["notice"]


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


def test_token_expiry_is_enforced():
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
