"""Prescription-recorded timing rules for catalogue-only medicines."""

from fastapi.testclient import TestClient
import pytest

from api.main import PROFILES, app
from api.prescription_support import PrescriptionRuleIn
from core.override import Override, OverrideRefused, apply_overrides
from core.profiles import Status, gate


client = TestClient(app)


def rule(**changes):
    value = {
        "catalogue_id": "nhs-dmd-12345",
        "display_name": "Example prescribed tablet 10 mg",
        "route": "oral",
        "doses_per_day": 2,
        "minimum_spacing_min": 300,
        "food_timing": "none",
        "confirmed_from_current_prescription": True,
    }
    value.update(changes)
    return value


def scan_body(**changes):
    value = {
        "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
        "start_date": "2027-02-07",
        "days": 2,
        "medication_ids": [],
        "prescription_rules": [rule()],
        "demo_mode": False,
    }
    value.update(changes)
    return value


def test_prescription_rule_requires_explicit_confirmation():
    with pytest.raises(ValueError, match="confirm"):
        PrescriptionRuleIn(**rule(confirmed_from_current_prescription=False))


def test_frequency_alone_does_not_become_a_solver_rule():
    with pytest.raises(ValueError, match="structured timing"):
        PrescriptionRuleIn(
            **rule(minimum_spacing_min=None, food_timing="none")
        )


def test_confirmed_prescription_rule_is_solver_eligible_with_distinct_provenance():
    profile = PrescriptionRuleIn(**rule()).to_profile()

    assert profile.status is Status.PRESCRIPTION_RECORDED
    assert profile.solver_eligible is True
    assert profile.doses_per_day == 2
    assert profile.min_interval_min == 300
    assert "did not infer" in profile.provenance_note
    gate([profile], demo_mode=False)


def test_prescription_frequency_can_reuse_reviewed_label_timing_facts():
    recorded = PrescriptionRuleIn(
        **rule(
            catalogue_id="curated-metformin",
            base_profile_id="metformin_500_bd",
            doses_per_day=3,
            minimum_spacing_min=None,
            food_timing="none",
        )
    ).to_profile(PROFILES["metformin_500_bd"])

    assert recorded.doses_per_day == 3
    assert recorded.food_state == PROFILES["metformin_500_bd"].food_state
    assert recorded.source_reviewed_by == "Saqer A.D., MSc"


def test_interaction_demo_payload_preserves_pairwise_calcium_spacing():
    calcium_rule = {
        "catalogue_id": "calceos-500mg-400iu-chewable-tablets",
        "base_profile_id": "calceos_500_400_bd",
        "display_name": "Calceos 500 mg/400 IU chewable tablets",
        "route": "oral",
        "doses_per_day": 2,
        "minimum_spacing_min": 240,
        "food_timing": "none",
        "confirmed_from_current_prescription": True,
    }
    response = client.post(
        "/api/case",
        json={
            "city": "Riyadh",
            "iftar": "17:42",
            "suhoor_end": "05:13",
            "medication_ids": ["levothyroxine_100_od"],
            "prescription_rules": [calcium_rule],
            "demo_mode": False,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["fit_status"] == "FITS"
    calcium_times = [
        dose["t"]
        for dose in body["schedule"]
        if dose["name_en"].startswith("Calceos")
    ]
    levothyroxine = next(
        dose
        for dose in body["schedule"]
        if dose["profile_id"] == "levothyroxine_100_od"
    )
    assert len(calcium_times) == 2
    assert all(abs(levothyroxine["t"] - time) >= 240 for time in calcium_times)
    assert "calcium salt" in levothyroxine["rationale"]


def test_month_solver_accepts_a_catalogue_only_medicine_with_confirmed_timing():
    response = client.post("/api/month/solve", json=scan_body())

    assert response.status_code == 200, response.text
    out = response.json()
    assert out["constraint_sources"][0]["status"] == "PRESCRIPTION_RECORDED"
    assert out["constraint_sources"][0]["medicine"] == rule()["display_name"]
    assert out["days_evaluated"] == 2


def test_prescan_and_case_accept_the_same_prescription_rule():
    prescan = client.post("/api/prescan", json=scan_body())
    case = client.post(
        "/api/case",
        json={
            "city": "Riyadh",
            "iftar": "17:42",
            "suhoor_end": "05:13",
            "medication_ids": [],
            "prescription_rules": [rule()],
            "demo_mode": False,
        },
    )

    assert prescan.status_code == 200, prescan.text
    assert prescan.json()["constraint_sources"][0]["status"] == "PRESCRIPTION_RECORDED"
    assert case.status_code == 200, case.text
    assert case.json()["schedule"] is not None


def test_pharmacist_view_keeps_prescription_provenance():
    case = client.post(
        "/api/case",
        json={
            "medication_ids": [],
            "prescription_rules": [rule()],
            "demo_mode": True,
        },
    ).json()
    patient_session = client.post(
        "/api/auth/demo-session", json={"role": "PATIENT"}
    ).json()["access_token"]
    referral_response = client.post(
        f"/api/case/{case['case_id']}/refer",
        headers={"Authorization": f"Bearer {patient_session}"},
    )
    assert referral_response.status_code == 200, referral_response.text
    referral = referral_response.json()
    token = referral["review_url"].split("/")[-1]
    session = client.post(
        "/api/auth/demo-session", json={"role": "PHARMACIST"}
    ).json()["access_token"]

    response = client.get(
        f"/api/review/{token}",
        headers={"Authorization": f"Bearer {session}"},
    )

    assert response.status_code == 200, response.text
    medicine = response.json()["medications"][0]
    assert medicine["constraint_status"] == "PRESCRIPTION_RECORDED"
    assert "current prescription" in medicine["provenance_note"]


def test_pharmacist_cannot_relax_a_recorded_prescriber_instruction():
    profile = PrescriptionRuleIn(**rule()).to_profile()
    override = Override(
        profile.id,
        "min_interval_min",
        240,
        "reduce the prescribed gap",
        "Demo Pharmacist",
    )

    with pytest.raises(OverrideRefused, match="prescription review"):
        apply_overrides([profile], [override])
