from __future__ import annotations

import secrets

from fastapi.testclient import TestClient

from api import pharmacy_routes
from api.main import CASE_STORE, app


client = TestClient(app)


def _headers(role: str) -> dict[str, str]:
    response = client.post("/api/auth/demo-session", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _case(ids: list[str]):
    response = client.post(
        "/api/case",
        json={"medication_ids": ids, "demo_mode": True},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _refer(case_id: str):
    return _refer_as(case_id, _headers("PATIENT"))


def test_demo_pharmacist_uses_presenter_name():
    response = client.post("/api/auth/demo-session", json={"role": "PHARMACIST"})
    assert response.status_code == 200, response.text
    assert response.json()["user"]["legal_name"] == "Dr Rayan Al-Anezi"


def _refer_as(case_id: str, headers: dict[str, str], patient_message: str = ""):
    response = client.post(
        f"/api/case/{case_id}/refer",
        headers=headers,
        json={"patient_message": patient_message},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_handoff_moves_from_patient_queue_to_opened_and_approved():
    case = _case(["metformin_500_bd", "atorvastatin_20_od"])
    referral = _refer(case["case_id"])
    token = referral["review_url"].split("/")[-1]

    waiting = client.get(referral["status_url"]).json()
    dashboard = client.get("/api/pharmacist/dashboard", headers=_headers("PHARMACIST")).json()
    queue_item = next(item for item in dashboard["queue"] if item["case_id"] == case["case_id"])

    assert waiting["state"] == "WAITING"
    assert queue_item["review_url"] == referral["review_url"]

    opened = client.get(f"/api/review/{token}", headers=_headers("PHARMACIST"))
    assert opened.status_code == 200, opened.text
    assert client.get(referral["status_url"]).json()["state"] == "OPENED"

    approved = client.post(
        f"/api/review/{token}/approve",
        headers=_headers("PHARMACIST"),
        json={"note": "Timing plan reviewed with the recorded prescription."},
    )
    assert approved.status_code == 200, approved.text
    patient_status = client.get(referral["status_url"]).json()
    assert patient_status["state"] == "APPROVED"
    assert patient_status["can_create_reminders"] is True


def test_infeasible_case_cannot_be_approved_and_token_remains_usable():
    case = _case(
        [
            "metformin_500_bd",
            "atorvastatin_20_od",
            "omeprazole_20_od",
            "gliclazide_mr_od",
            "demo_tds_oral",
        ]
    )
    assert case["feasible"] is False
    referral = _refer(case["case_id"])
    token = referral["review_url"].split("/")[-1]
    headers = _headers("PHARMACIST")

    blocked = client.post(f"/api/review/{token}/approve", headers=headers, json={})

    assert blocked.status_code == 422
    assert "cannot be approved" in blocked.json()["detail"]
    assert client.get(f"/api/review/{token}", headers=headers).status_code == 200


def test_patient_facing_note_is_required_when_returning_a_case():
    case = _case(["metformin_500_bd"])
    referral = _refer(case["case_id"])
    token = referral["review_url"].split("/")[-1]
    headers = _headers("PHARMACIST")

    missing = client.post(f"/api/review/{token}/revise", headers=headers, json={})
    accepted = client.post(
        f"/api/review/{token}/revise",
        headers=headers,
        json={"note": "Please ask your prescriber to review the recorded frequency."},
    )

    assert missing.status_code == 422
    assert accepted.status_code == 200
    status = client.get(referral["status_url"]).json()
    assert status["state"] == "CHANGES_REQUESTED"
    assert "prescriber" in status["decision_note"].lower()


def test_case_conversation_is_private_and_does_not_consume_review_token():
    patient = client.post(
        "/api/auth/register",
        json={
            "email": "handoff-owner@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
            "legal_name": "Handoff Owner",
        },
    )
    if patient.status_code == 422 and "already exists" in patient.text:
        patient = client.post(
            "/api/auth/login",
            json={"email": "handoff-owner@example.test", "password": "Strong-pass-2027"},
        )
    assert patient.status_code == 200, patient.text
    patient_headers = {"Authorization": f"Bearer {patient.json()['access_token']}"}

    stranger = client.post(
        "/api/auth/register",
        json={
            "email": "handoff-stranger@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
            "legal_name": "Different Patient",
        },
    )
    if stranger.status_code == 422 and "already exists" in stranger.text:
        stranger = client.post(
            "/api/auth/login",
            json={"email": "handoff-stranger@example.test", "password": "Strong-pass-2027"},
        )
    assert stranger.status_code == 200, stranger.text
    stranger_headers = {"Authorization": f"Bearer {stranger.json()['access_token']}"}

    case = _case(["metformin_500_bd", "atorvastatin_20_od"])
    referral = _refer_as(
        case["case_id"],
        patient_headers,
        "I work night shifts. Please check the proposed times.",
    )
    token = referral["review_url"].split("/")[-1]
    pharmacist_headers = _headers("PHARMACIST")

    initial = client.get(
        f"/api/case/{case['case_id']}/conversation", headers=patient_headers
    )
    assert initial.status_code == 200, initial.text
    assert initial.json()["messages"][0]["sender_role"] == "PATIENT"
    assert client.get(
        f"/api/case/{case['case_id']}/conversation", headers=stranger_headers
    ).status_code == 403

    reply = client.post(
        f"/api/review/{token}/message",
        headers=pharmacist_headers,
        json={"text": "What time does your night shift normally finish?"},
    )
    assert reply.status_code == 200, reply.text
    assert reply.json()["messages"][-1]["sender_role"] == "PHARMACIST"

    patient_reply = client.post(
        f"/api/case/{case['case_id']}/conversation",
        headers=patient_headers,
        json={"text": "Usually at 03:30."},
    )
    assert patient_reply.status_code == 200, patient_reply.text
    assert patient_reply.json()["status"]["message_count"] == 3

    # Sending messages never spends the single-use clinical decision token.
    review = client.get(f"/api/review/{token}", headers=pharmacist_headers)
    assert review.status_code == 200, review.text
    assert len(review.json()["conversation"]) == 3
    approved = client.post(
        f"/api/review/{token}/approve",
        headers=pharmacist_headers,
        json={"note": "The recorded timing plan was reviewed with the patient."},
    )
    assert approved.status_code == 200, approved.text
    reviewed_result = client.get(
        f"/api/case/{case['case_id']}/review-result", headers=patient_headers
    )
    assert reviewed_result.status_code == 200, reviewed_result.text
    assert reviewed_result.json()["review_status"]["state"] == "APPROVED"
    assert reviewed_result.json()["schedule"]
    assert client.get(
        f"/api/case/{case['case_id']}/review-result", headers=stranger_headers
    ).status_code == 403


def test_case_conversation_rejects_blank_messages():
    patient_headers = _headers("PATIENT")
    case = _case(["metformin_500_bd"])
    referral = _refer_as(case["case_id"], patient_headers)
    token = referral["review_url"].split("/")[-1]

    patient_blank = client.post(
        f"/api/case/{case['case_id']}/conversation",
        headers=patient_headers,
        json={"text": "   "},
    )
    pharmacist_blank = client.post(
        f"/api/review/{token}/message",
        headers=_headers("PHARMACIST"),
        json={"text": "   "},
    )

    assert patient_blank.status_code == 422
    assert pharmacist_blank.status_code == 422


def test_patient_has_one_editable_message_until_pharmacist_replies():
    patient_headers = _headers("PATIENT")
    case = _case(["metformin_500_bd"])
    referral = _refer_as(
        case["case_id"],
        patient_headers,
        "I normally finish work at 03:15.",
    )
    token = referral["review_url"].split("/")[-1]
    pharmacist_headers = _headers("PHARMACIST")

    conversation = client.get(
        f"/api/case/{case['case_id']}/conversation", headers=patient_headers
    ).json()
    pending_id = conversation["permissions"]["editable_message_id"]
    assert conversation["permissions"] == {
        "can_send": False,
        "can_edit": True,
        "can_delete": True,
        "can_withdraw": True,
        "editable_message_id": pending_id,
        "waiting_for_pharmacist": True,
    }

    blocked = client.post(
        f"/api/case/{case['case_id']}/conversation",
        headers=patient_headers,
        json={"text": "A second unanswered message."},
    )
    assert blocked.status_code == 409

    edited = client.put(
        f"/api/case/{case['case_id']}/conversation/{pending_id}",
        headers=patient_headers,
        json={"text": "Correction: I normally finish work at 03:30."},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["messages"][-1]["edited_at"]

    deleted = client.delete(
        f"/api/case/{case['case_id']}/conversation/{pending_id}",
        headers=patient_headers,
    )
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["permissions"]["can_send"] is True

    replacement = client.post(
        f"/api/case/{case['case_id']}/conversation",
        headers=patient_headers,
        json={"text": "I normally finish work at 03:30."},
    )
    assert replacement.status_code == 200, replacement.text
    assert replacement.json()["permissions"]["can_send"] is False

    pharmacist_reply = client.post(
        f"/api/review/{token}/message",
        headers=pharmacist_headers,
        json={"text": "Thank you. Is 03:30 consistent every day?"},
    )
    assert pharmacist_reply.status_code == 200, pharmacist_reply.text
    assert pharmacist_reply.json()["permissions"]["can_send"] is True

    next_turn = client.post(
        f"/api/case/{case['case_id']}/conversation",
        headers=patient_headers,
        json={"text": "Yes, including weekends."},
    )
    assert next_turn.status_code == 200, next_turn.text
    assert next_turn.json()["permissions"]["waiting_for_pharmacist"] is True


def test_patient_review_centre_and_case_store_keep_submitted_case():
    patient_headers = _headers("PATIENT")
    case = _case(["metformin_500_bd", "atorvastatin_20_od"])
    _refer_as(case["case_id"], patient_headers, "Please review this plan.")

    centre = client.get("/api/patient/reviews", headers=patient_headers)
    assert centre.status_code == 200, centre.text
    item = next(
        review for review in centre.json()["reviews"] if review["case_id"] == case["case_id"]
    )
    assert item["status"]["state"] == "WAITING"
    assert item["conversation"]["permissions"]["waiting_for_pharmacist"] is True

    reloaded = CASE_STORE.load_all()[case["case_id"]]
    assert reloaded["review"]["messages"][0]["text"] == "Please review this plan."
    assert reloaded["result"].feasible is True
    assert reloaded["profiles"]["metformin_500_bd"].name_en.startswith("Metformin")


def test_patient_review_centre_is_owner_only_and_pharmacist_sees_queue():
    owner_headers = _headers("PATIENT")
    owner_case = _case(["metformin_500_bd"])
    _refer_as(owner_case["case_id"], owner_headers, "Please review my timing plan.")

    stranger = client.post(
        "/api/auth/register",
        json={
            "email": f"review-owner-{secrets.token_hex(5)}@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
            "legal_name": "Second Patient",
        },
    )
    assert stranger.status_code == 200, stranger.text
    stranger_headers = {"Authorization": f"Bearer {stranger.json()['access_token']}"}
    stranger_case = _case(["atorvastatin_20_od"])
    _refer_as(stranger_case["case_id"], stranger_headers, "Please review this plan too.")

    owner_reviews = client.get("/api/patient/reviews", headers=owner_headers)
    stranger_reviews = client.get("/api/patient/reviews", headers=stranger_headers)
    assert owner_reviews.status_code == 200, owner_reviews.text
    assert stranger_reviews.status_code == 200, stranger_reviews.text
    assert owner_case["case_id"] in {
        item["case_id"] for item in owner_reviews.json()["reviews"]
    }
    assert stranger_case["case_id"] not in {
        item["case_id"] for item in owner_reviews.json()["reviews"]
    }
    assert stranger_case["case_id"] in {
        item["case_id"] for item in stranger_reviews.json()["reviews"]
    }

    dashboard = client.get("/api/pharmacist/dashboard", headers=_headers("PHARMACIST"))
    assert dashboard.status_code == 200, dashboard.text
    queued_ids = {item["case_id"] for item in dashboard.json()["queue"]}
    assert {owner_case["case_id"], stranger_case["case_id"]} <= queued_ids


def test_patient_can_withdraw_own_unanswered_review_only():
    owner_headers = _headers("PATIENT")
    case = _case(["metformin_500_bd"])
    referral = _refer_as(case["case_id"], owner_headers, "Please review this request.")
    token = referral["review_url"].split("/")[-1]

    stranger = client.post(
        "/api/auth/register",
        json={
            "email": f"withdraw-stranger-{secrets.token_hex(5)}@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
            "legal_name": "Different Patient",
        },
    )
    assert stranger.status_code == 200, stranger.text
    stranger_headers = {"Authorization": f"Bearer {stranger.json()['access_token']}"}
    assert client.delete(
        f"/api/patient/reviews/{case['case_id']}", headers=stranger_headers
    ).status_code == 403

    withdrawn = client.delete(
        f"/api/patient/reviews/{case['case_id']}", headers=owner_headers
    )
    assert withdrawn.status_code == 200, withdrawn.text
    assert withdrawn.json()["status"] == "WITHDRAWN"
    assert case["case_id"] not in {
        item["case_id"]
        for item in client.get("/api/patient/reviews", headers=owner_headers).json()["reviews"]
    }
    assert client.get(
        f"/api/review/{token}", headers=_headers("PHARMACIST")
    ).status_code == 403
    assert case["case_id"] not in {
        item["case_id"]
        for item in client.get(
            "/api/pharmacist/dashboard", headers=_headers("PHARMACIST")
        ).json()["queue"]
    }
    assert CASE_STORE.load_all()[case["case_id"]]["status"] == "REVIEW_WITHDRAWN"


def test_patient_cannot_withdraw_after_pharmacist_replies():
    patient_headers = _headers("PATIENT")
    case = _case(["metformin_500_bd"])
    referral = _refer_as(case["case_id"], patient_headers, "Please review this request.")
    token = referral["review_url"].split("/")[-1]
    response = client.post(
        f"/api/review/{token}/message",
        headers=_headers("PHARMACIST"),
        json={"text": "I have started reviewing your timing plan."},
    )
    assert response.status_code == 200, response.text
    assert response.json()["permissions"]["can_withdraw"] is False

    blocked = client.delete(
        f"/api/patient/reviews/{case['case_id']}", headers=patient_headers
    )
    assert blocked.status_code == 409


def test_caselens_returns_bounded_similar_history_without_private_text(monkeypatch):
    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "1")
    patient_headers = _headers("PATIENT")
    showcase = client.post("/api/demo/reset", headers=patient_headers)
    assert showcase.status_code == 200, showcase.text
    scenario = showcase.json()["scenarios"][0]
    token = scenario["review_url"].split("/")[-1]

    response = client.get(
        f"/api/review/{token}/similar-cases",
        headers=_headers("PHARMACIST"),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mode"] == "EVIDENCE_BOUNDED_CASE_RETRIEVAL"
    assert body["matches"]
    assert body["matches"][0]["similarity_score"] >= 70
    assert "recorded_outcome" in body["matches"][0]
    assert "messages" not in body["matches"][0]
    assert "decision_note" not in body["matches"][0]
    assert "never copies" in body["notice"]


def test_nearby_pharmacy_results_are_sorted_and_privacy_labelled(monkeypatch):
    monkeypatch.setattr(
        pharmacy_routes,
        "_query_overpass",
        lambda *_: {
            "elements": [
                {
                    "type": "node",
                    "id": 2,
                    "lat": 51.53,
                    "lon": -0.11,
                    "tags": {"amenity": "pharmacy", "name": "Far Pharmacy"},
                },
                {
                    "type": "node",
                    "id": 1,
                    "lat": 51.501,
                    "lon": -0.101,
                    "tags": {
                        "amenity": "pharmacy",
                        "name": "Near Pharmacy",
                        "opening_hours": "Mo-Sa 09:00-18:00",
                    },
                },
            ]
        },
    )
    pharmacy_routes._CACHE.clear()

    response = client.get("/api/pharmacies/nearby?lat=51.5&lon=-0.1&radius_m=5000")

    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["name"] for item in body["results"]] == ["Near Pharmacy", "Far Pharmacy"]
    assert body["distance_type"] == "straight_line_approximation"
    assert "not added to your account or persistent database" in body["notice"]
    assert "five minutes" in body["notice"]
    assert body["source"] == "OpenStreetMap contributors"


def test_demo_showcase_reset_seeds_named_repeatable_handoff(monkeypatch):
    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "1")
    patient_headers = _headers("PATIENT")

    first = client.post("/api/demo/reset", headers=patient_headers)
    assert first.status_code == 200, first.text
    first_body = first.json()
    assert first_body["status"] == "READY"
    assert [item["id"] for item in first_body["scenarios"]] == [
        "patient-handoff",
        "clean-agreement",
        "bounded-authority",
    ]
    assert all(item["case_label"] for item in first_body["scenarios"])
    old_token = first_body["scenarios"][0]["review_url"].split("/")[-1]

    second = client.post("/api/demo/reset", headers=patient_headers)
    assert second.status_code == 200, second.text
    assert client.get(
        f"/api/review/{old_token}", headers=_headers("PHARMACIST")
    ).status_code == 403

    dashboard = client.get(
        "/api/pharmacist/dashboard", headers=_headers("PHARMACIST")
    )
    assert dashboard.status_code == 200, dashboard.text
    queue = dashboard.json()["queue"]
    assert len(queue) == 3
    assert {item["case_label"] for item in queue} == {
        "Amina - fasting-risk timing check",
        "Yusuf - straightforward timing agreement",
        "Noor - arithmetic constraint review",
    }
    assert all(item["message_count"] == 1 for item in queue)
    patient_centre = client.get("/api/patient/reviews", headers=patient_headers)
    assert patient_centre.status_code == 200, patient_centre.text
    assert [item["case_label"] for item in patient_centre.json()["reviews"]] == [
        "Amina - fasting-risk timing check"
    ]


def test_demo_showcase_reset_rejects_non_demo_accounts(monkeypatch):
    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "1")
    suffix = secrets.token_hex(5)
    registered = client.post(
        "/api/auth/register",
        json={
            "email": f"showcase-{suffix}@example.test",
            "password": "Strong-pass-2027",
            "role": "PATIENT",
            "legal_name": "Real Account",
        },
    )
    assert registered.status_code == 200, registered.text
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}

    denied = client.post("/api/demo/reset", headers=headers)

    assert denied.status_code == 404


def test_review_status_stays_approved_after_reminders_are_released(monkeypatch):
    monkeypatch.setenv("HILAL_ENABLE_DEMO_AUTH", "1")
    case = _case(["metformin_500_bd", "atorvastatin_20_od"])
    referral = _refer(case["case_id"])
    token = referral["review_url"].split("/")[-1]
    approved = client.post(
        f"/api/review/{token}/approve",
        headers=_headers("PHARMACIST"),
        json={"note": "The reviewed timing plan is agreed."},
    )
    assert approved.status_code == 200, approved.text

    first = client.post(f"/api/case/{case['case_id']}/reminders")
    second = client.post(f"/api/case/{case['case_id']}/reminders")
    status = client.get(f"/api/case/{case['case_id']}/review-status")

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert status.json()["state"] == "APPROVED"
    assert status.json()["can_create_reminders"] is True
