from __future__ import annotations

import secrets

from fastapi.testclient import TestClient

from api.main import app


client = TestClient(app)


def _demo_headers(role: str) -> dict[str, str]:
    response = client.post("/api/auth/demo-session", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_auth_capabilities_report_demo_availability(monkeypatch):
    monkeypatch.delenv("HILAL_ENABLE_DEMO_AUTH", raising=False)
    default = client.get("/api/auth/capabilities")
    assert default.status_code == 200
    assert default.json()["demo_auth_enabled"] is True

    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "1")
    enabled = client.get("/api/auth/capabilities")
    assert enabled.status_code == 200
    assert enabled.json() == {
        "demo_auth_enabled": True,
        "patient_account_optional": True,
        "pharmacist_verification_required": True,
    }

    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "0")
    disabled = client.get("/api/auth/capabilities")
    assert disabled.status_code == 200
    assert disabled.json()["demo_auth_enabled"] is False


def test_patient_cannot_enter_pharmacist_portal():
    response = client.get("/api/pharmacist/dashboard", headers=_demo_headers("PATIENT"))
    assert response.status_code == 403
    assert "pharmacist account" in response.json()["detail"]


def test_pending_pharmacist_can_apply_but_cannot_act():
    suffix = secrets.token_hex(5)
    registered = client.post(
        "/api/auth/register",
        json={
            "email": f"pending-{suffix}@example.test",
            "password": "Strong-pass-2027",
            "role": "PHARMACIST",
            "legal_name": "Mariam Pending",
        },
    )
    assert registered.status_code == 200, registered.text
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}

    applied = client.post(
        "/api/pharmacist/verification/apply",
        headers=headers,
        json={
            "legal_name": "Mariam Pending",
            "jurisdiction": "GB",
            "registration_number": f"TEST-{suffix}",
            "workplace_email": f"mariam-{suffix}@pharmacy.test",
            "organisation_id": "test-pharmacy",
        },
    )
    assert applied.status_code == 200, applied.text
    assert (
        applied.json()["user"]["pharmacist_verification"]["status"]
        == "PENDING_REGISTER_CHECK"
    )
    assert client.get("/api/pharmacist/dashboard", headers=headers).status_code == 403


def test_admin_must_record_every_check_before_verification():
    suffix = secrets.token_hex(5)
    registered = client.post(
        "/api/auth/register",
        json={
            "email": f"review-{suffix}@example.test",
            "password": "Strong-pass-2027",
            "role": "PHARMACIST",
            "legal_name": "Aisha Reviewer",
        },
    ).json()
    pharmacist_headers = {"Authorization": f"Bearer {registered['access_token']}"}
    user_id = registered["user"]["id"]
    client.post(
        "/api/pharmacist/verification/apply",
        headers=pharmacist_headers,
        json={
            "legal_name": "Aisha Reviewer",
            "jurisdiction": "SA",
            "registration_number": f"SCFHS-{suffix}",
            "workplace_email": f"aisha-{suffix}@clinic.test",
            "organisation_id": "riyadh-clinic",
        },
    )
    admin_headers = _demo_headers("CLINIC_ADMIN")
    incomplete = client.post(
        f"/api/admin/pharmacists/{user_id}/decision",
        headers=admin_headers,
        json={
            "approved": True,
            "legal_name_match": True,
            "profession_match": True,
            "registration_active": False,
            "workplace_email_checked": True,
            "prescribing_authority": False,
            "evidence_note": "SCFHS registration was not active.",
        },
    )
    assert incomplete.status_code == 200
    assert incomplete.json()["user"]["pharmacist_verification"]["status"] == "REJECTED"
    assert client.get("/api/pharmacist/dashboard", headers=pharmacist_headers).status_code == 403


def test_verified_demo_pharmacist_has_separate_prescriber_permission():
    headers = _demo_headers("PHARMACIST")
    me = client.get("/api/auth/me", headers=headers)
    dashboard = client.get("/api/pharmacist/dashboard", headers=headers)

    assert me.status_code == 200
    verification = me.json()["pharmacist_verification"]
    assert verification["status"] == "VERIFIED"
    assert verification["method"] == "DEMONSTRATION_RECORD"
    assert verification["prescribing_authority"] is False
    assert dashboard.status_code == 200
    assert "token grants case access" in dashboard.json()["authority_rule"]


def test_complete_manual_register_check_unlocks_pharmacist_portal():
    suffix = secrets.token_hex(5)
    registered = client.post(
        "/api/auth/register",
        json={
            "email": f"approved-{suffix}@example.test",
            "password": "Strong-pass-2027",
            "role": "PHARMACIST",
            "legal_name": "Noura Approved",
        },
    ).json()
    headers = {"Authorization": f"Bearer {registered['access_token']}"}
    user_id = registered["user"]["id"]
    client.post(
        "/api/pharmacist/verification/apply",
        headers=headers,
        json={
            "legal_name": "Noura Approved",
            "jurisdiction": "GB",
            "registration_number": f"GPHC-{suffix}",
            "workplace_email": f"noura-{suffix}@pharmacy.test",
            "organisation_id": "test-pharmacy",
        },
    )
    decision = client.post(
        f"/api/admin/pharmacists/{user_id}/decision",
        headers=_demo_headers("CLINIC_ADMIN"),
        json={
            "approved": True,
            "legal_name_match": True,
            "profession_match": True,
            "registration_active": True,
            "workplace_email_checked": True,
            "prescribing_authority": False,
            "evidence_note": "Manually matched against the test register record.",
        },
    )

    assert decision.status_code == 200, decision.text
    assert decision.json()["user"]["pharmacist_verification"]["status"] == "VERIFIED"
    assert client.get("/api/pharmacist/dashboard", headers=headers).status_code == 200


def test_demo_pharmacist_cannot_act_on_non_demo_case():
    headers = _demo_headers("PHARMACIST")
    case = client.post(
        "/api/case",
        json={
            "iftar": "18:00",
            "suhoor_end": "05:00",
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": False,
        },
    ).json()
    patient = client.post(
        "/api/auth/register",
        json={
            "email": f"patient-{secrets.token_hex(5)}@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
        },
    ).json()
    token = client.post(
        f"/api/case/{case['case_id']}/refer",
        headers={"Authorization": f"Bearer {patient['access_token']}"},
    ).json()["review_url"].split("/")[-1]

    denied = client.get(f"/api/review/{token}", headers=headers)
    assert denied.status_code == 403
    assert "demonstration identities" in denied.json()["detail"]


def test_review_token_does_not_replace_pharmacist_authentication():
    case = client.post(
        "/api/case",
        json={
            "iftar": "18:00",
            "suhoor_end": "05:00",
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": True,
        },
    ).json()
    token = client.post(
        f"/api/case/{case['case_id']}/refer",
        headers=_demo_headers("PATIENT"),
    ).json()["review_url"].split("/")[-1]

    assert client.get(f"/api/review/{token}").status_code == 401
    assert client.get(f"/api/review/{token}", headers=_demo_headers("PATIENT")).status_code == 403
    assert client.get(f"/api/review/{token}", headers=_demo_headers("PHARMACIST")).status_code == 200


def test_patient_can_calculate_without_login_but_must_login_to_refer():
    case = client.post(
        "/api/case",
        json={
            "iftar": "18:00",
            "suhoor_end": "05:00",
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": True,
        },
    )
    assert case.status_code == 200

    case_id = case.json()["case_id"]
    anonymous = client.post(f"/api/case/{case_id}/refer")
    authenticated = client.post(
        f"/api/case/{case_id}/refer",
        headers=_demo_headers("PATIENT"),
    )

    assert anonymous.status_code == 401
    assert authenticated.status_code == 200
    assert authenticated.json()["review_url"].startswith("/review/")
