from __future__ import annotations

import json
import urllib.error

from fastapi.testclient import TestClient

from api.main import app


client = TestClient(app)


class _ProviderResponse:
    def __init__(self, status: int = 202, payload: dict | None = None):
        self.status = status
        self._payload = json.dumps(payload or {"message_id": "n8n-demo-message"}).encode()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _size: int):
        return self._payload


def _headers(role: str) -> dict[str, str]:
    response = client.post("/api/auth/demo-session", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _capture_provider(monkeypatch):
    captured: list[dict] = []

    def urlopen(request, timeout):
        assert timeout <= 20
        captured.append(
            {
                "body": json.loads(request.data),
                "authorization": request.headers.get("Authorization"),
            }
        )
        return _ProviderResponse()

    monkeypatch.setattr("core.automation.urllib.request.urlopen", urlopen)
    return captured


def test_automation_status_exposes_capability_without_secrets(monkeypatch):
    monkeypatch.setenv("HILAL_N8N_EVENTS_WEBHOOK_URL", "https://n8n.example/events")
    monkeypatch.delenv("HILAL_N8N_CLINIC_WEBHOOK_URL", raising=False)
    result = client.get("/api/automation/status")

    assert result.status_code == 200
    body = result.json()
    assert body["mode"] == "NOTIFICATION_ONLY"
    assert body["lifecycle_events_configured"] is True
    assert body["clinic_queue_configured"] is False
    assert body["authority"] == {
        "can_notify": True,
        "can_approve": False,
        "can_reject": False,
        "can_prescribe": False,
        "can_relax_constraints": False,
        "can_verify_professional": False,
    }
    assert "webhook" not in json.dumps(body).lower()


def test_lifecycle_events_are_notification_only(monkeypatch):
    captured = _capture_provider(monkeypatch)
    monkeypatch.setenv("HILAL_N8N_EVENTS_WEBHOOK_URL", "https://n8n.example/events")
    monkeypatch.setenv("HILAL_N8N_WEBHOOK_KEY", "demo-webhook-key")
    monkeypatch.setenv("HILAL_PUBLIC_APP_URL", "https://hilal.example")

    patient_headers = _headers("PATIENT")
    case = client.post(
        "/api/case",
        json={"medication_ids": ["metformin_500_bd"], "demo_mode": True},
    ).json()
    referral = client.post(
        f"/api/case/{case['case_id']}/refer",
        headers=patient_headers,
        json={"patient_message": "Please review my fasting plan."},
    )
    assert referral.status_code == 200, referral.text
    assert referral.json()["automation"]["status"] == "DELIVERED"

    token = referral.json()["review_url"].split("/")[-1]
    decision = client.post(
        f"/api/review/{token}/approve",
        headers=_headers("PHARMACIST"),
        json={"note": "Reviewed with the recorded prescription."},
    )
    assert decision.status_code == 200, decision.text
    assert decision.json()["automation"]["status"] == "DELIVERED"

    reminders = client.post(f"/api/case/{case['case_id']}/reminders")
    assert reminders.status_code == 200, reminders.text
    assert reminders.json()["automation"]["status"] == "DELIVERED"

    assert [item["body"]["event"] for item in captured] == [
        "HILAL_PATIENT_REFERRAL_CREATED",
        "HILAL_PHARMACIST_REVIEW_COMPLETED",
        "HILAL_REVIEWED_REMINDERS_READY",
    ]
    assert captured[0]["body"]["payload"]["review"]["url"].startswith(
        "https://hilal.example/review/"
    )
    for item in captured:
        assert item["authorization"] == "Bearer demo-webhook-key"
        assert item["body"]["authority"] == {
            "notification_only": True,
            "can_make_clinical_decision": False,
            "can_change_prescription": False,
        }


def test_provider_failure_never_reverses_a_referral(monkeypatch):
    monkeypatch.setenv("HILAL_N8N_EVENTS_WEBHOOK_URL", "https://n8n.example/events")

    def fail_provider(_request, timeout):
        raise urllib.error.URLError("offline")

    monkeypatch.setattr("core.automation.urllib.request.urlopen", fail_provider)
    case = client.post(
        "/api/case",
        json={"medication_ids": ["metformin_500_bd"], "demo_mode": True},
    ).json()
    referral = client.post(
        f"/api/case/{case['case_id']}/refer",
        headers=_headers("PATIENT"),
        json={},
    )

    assert referral.status_code == 200
    assert referral.json()["status"] == "WAITING"
    assert referral.json()["automation"]["status"] == "DELIVERY_FAILED"


def test_external_pharmacy_send_requires_second_confirmation_and_is_idempotent(monkeypatch):
    captured = _capture_provider(monkeypatch)
    monkeypatch.setenv(
        "HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL",
        "https://n8n.example/external-pharmacy",
    )
    headers = _headers("PATIENT")
    draft = client.post(
        "/api/pharmacy-outreach/draft",
        headers=headers,
        json={
            "city": "Riyadh",
            "iftar": "17:42",
            "suhoor_end": "05:13",
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": True,
            "pharmacy_name": "Crescent Community Pharmacy",
            "pharmacy_email": "review@crescent.example",
            "callback_detail": "patient@example.test",
            "patient_note": "I eat suhoor at 04:45.",
            "consent_to_share": True,
        },
    )
    assert draft.status_code == 200, draft.text
    handoff_id = draft.json()["handoff_id"]

    refused = client.post(
        f"/api/pharmacy-outreach/{handoff_id}/send",
        headers=headers,
        json={"confirm_send": False},
    )
    assert refused.status_code == 422
    assert captured == []

    sent = client.post(
        f"/api/pharmacy-outreach/{handoff_id}/send",
        headers=headers,
        json={"confirm_send": True},
    )
    assert sent.status_code == 200, sent.text
    assert sent.json()["status"] == "SENT"
    assert sent.json()["idempotent"] is False
    assert len(captured) == 1
    payload = captured[0]["body"]
    assert payload["event"] == "HILAL_EXTERNAL_PHARMACY_SEND_CONFIRMED"
    assert payload["payload"]["recipient_email"] == "review@crescent.example"
    assert payload["payload"]["confirmed_by_patient"] is True
    assert "did not create a dose" in payload["payload"]["body"]

    repeated = client.post(
        f"/api/pharmacy-outreach/{handoff_id}/send",
        headers=headers,
        json={"confirm_send": True},
    )
    assert repeated.status_code == 200
    assert repeated.json()["idempotent"] is True
    assert len(captured) == 1


def test_clinic_queue_uses_the_same_notification_only_envelope(monkeypatch):
    captured = _capture_provider(monkeypatch)
    monkeypatch.setenv(
        "HILAL_N8N_CLINIC_WEBHOOK_URL",
        "https://n8n.example/clinic-queue",
    )
    response = client.post(
        "/api/intelligence/clinic/notify",
        headers=_headers("PHARMACIST"),
        json={
            "pharmacist_queue_id": "demo-pharmacy",
            "patients": [
                {
                    "case_id": "clinic-impossible-1",
                    "label": "Synthetic long-fast case",
                    "calibration": {"city": "London", "method": "MWL"},
                    "start_date": "2026-07-15",
                    "days": 3,
                    "medication_ids": ["cefalexin_500_q8h"],
                    "demo_mode": True,
                }
            ],
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "DISPATCHED"
    assert len(captured) == 1
    envelope = captured[0]["body"]
    assert envelope["event"] == "HILAL_CLINIC_QUEUE_READY"
    assert envelope["payload"]["pharmacist_queue_id"] == "demo-pharmacy"
    assert envelope["authority"] == {
        "notification_only": True,
        "can_make_clinical_decision": False,
        "can_change_prescription": False,
    }
