from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import app


client = TestClient(app)


def _headers(role: str) -> dict[str, str]:
    response = client.post("/api/auth/demo-session", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _body(**changes):
    value = {
        "city": "Riyadh",
        "iftar": "17:42",
        "suhoor_end": "05:13",
        "medication_ids": ["metformin_500_bd", "gliclazide_mr_od"],
        "demo_mode": True,
        "pharmacy_name": "Crescent Community Pharmacy",
        "pharmacy_email": "review@crescent.example",
        "callback_detail": "Reply to patient@example.test",
        "patient_note": "I usually eat suhoor at 04:45.",
        "consent_to_share": True,
    }
    value.update(changes)
    return value


def test_outreach_requires_authenticated_patient_and_explicit_consent():
    assert client.post("/api/pharmacy-outreach/draft", json=_body()).status_code == 401
    assert client.post(
        "/api/pharmacy-outreach/draft",
        headers=_headers("PHARMACIST"),
        json=_body(),
    ).status_code == 403

    missing_consent = client.post(
        "/api/pharmacy-outreach/draft",
        headers=_headers("PATIENT"),
        json=_body(consent_to_share=False),
    )
    assert missing_consent.status_code == 422
    assert "consent" in missing_consent.json()["detail"]


def test_outreach_refuses_invalid_recipient_email():
    response = client.post(
        "/api/pharmacy-outreach/draft",
        headers=_headers("PATIENT"),
        json=_body(pharmacy_email="not-an-email"),
    )
    assert response.status_code == 422
    assert "valid pharmacy email" in response.text


def test_outreach_compiles_a_bounded_standalone_email_without_sending():
    response = client.post(
        "/api/pharmacy-outreach/draft",
        headers=_headers("PATIENT"),
        json=_body(),
    )
    assert response.status_code == 200, response.text
    result = response.json()

    assert result["status"] == "DRAFT_READY"
    assert result["recipient"] == "review@crescent.example"
    assert result["compiler"]["mode"] == "BOUNDED_TEMPLATE"
    assert result["compiler"]["generative_ai_used"] is False
    assert result["automation"]["sent"] is False
    assert result["automation"]["mode"] == "PATIENT_CONTROLLED_DRAFT"
    assert "Metformin 500 mg tablet, twice daily" in result["body"]
    assert "Gliclazide MR 30 mg, once daily" in result["body"]
    assert "Iftar: 17:42" in result["body"]
    assert "Suhoor cutoff: 05:13" in result["body"]
    assert "I usually eat suhoor at 04:45." in result["body"]
    assert "evaluated timing only" in result["body"]
    assert "did not create a dose" in result["body"]
    assert "review token" in result["privacy"]["omitted"]

    audit = client.get(f"/api/case/{result['case_id']}/audit")
    assert audit.status_code == 200
    assert audit.json()[-1]["action"] == "PHARMACY_OUTREACH_DRAFTED"


def test_demo_patient_cannot_prepare_a_non_demo_outreach():
    response = client.post(
        "/api/pharmacy-outreach/draft",
        headers=_headers("PATIENT"),
        json=_body(demo_mode=False),
    )
    assert response.status_code == 403
    assert "demonstration identities" in response.text
