from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from core.adhan import Calibration
from core.clinic import ClinicCase, triage_clinic
from core.journey import JourneyDosePair, JourneyItinerary, audit_journey, parse_itinerary
from core.live_rescue import RescueEvent, parse_rescue_event, recover_day
from core.medicine_catalog import load_medicines
from core.profiles import load_profiles
from core.resilience import (
    RoutineProfile,
    maximum_window_loss,
    parse_routine,
    reduced_window,
    stress_test_month,
)
from core.rx_mirror import MirrorRefused, compile_regimen, confirm_manifest
from core.solve import solve
from core.teach_back import create_session, evaluate_response
from core.window import build_window


PROFILES = load_profiles()
MEDICINES = load_medicines()
CLIENT = TestClient(app)
CLIENT.headers.update({
    "Authorization": "Bearer "
    + CLIENT.post("/api/auth/demo-session", json={"role": "PHARMACIST"}).json()["access_token"]
})


def _compile_demo():
    return compile_regimen(
        "Metformin 500 mg twice daily\nCefalexin 500 mg three times daily",
        MEDICINES,
        PROFILES,
    )


def test_rx_mirror_extracts_frequency_without_once_daily_fallthrough():
    manifest = _compile_demo()

    assert manifest["status"] == "AWAITING_CONFIRMATION"
    assert manifest["medication_ids"] == []
    assert manifest["ready_for_solver"] is False
    assert [
        line["fields"]["prescribed_frequency_per_day"]["value"]
        for line in manifest["lines"]
    ] == [2, 3]


def test_rx_mirror_abstains_when_frequency_is_missing():
    manifest = compile_regimen("Metformin 500 mg tablets", MEDICINES, PROFILES)

    assert manifest["status"] == "NEEDS_CLARIFICATION"
    assert manifest["lines"][0]["issues"][0]["code"] == "FREQUENCY_MISSING"


def test_rx_mirror_requires_every_line_confirmation_before_emitting_ids():
    manifest = _compile_demo()

    with pytest.raises(MirrorRefused, match="every medicine line"):
        confirm_manifest(
            manifest,
            [
                {
                    "line_index": 0,
                    "catalogue_id": "metformin-500mg-tablets",
                    "prescribed_frequency_per_day": 2,
                }
            ],
            PROFILES,
        )

    confirmed = confirm_manifest(
        manifest,
        [
            {
                "line_index": 0,
                "catalogue_id": "metformin-500mg-tablets",
                "prescribed_frequency_per_day": 2,
            },
            {
                "line_index": 1,
                "catalogue_id": "cefalexin-500mg-capsules",
                "prescribed_frequency_per_day": 3,
            },
        ],
        PROFILES,
    )

    assert confirmed["ready_for_solver"] is True
    assert confirmed["medication_ids"] == [
        "metformin_500_bd",
        "cefalexin_500_q8h",
    ]


def test_rx_mirror_confirmation_cannot_change_explicit_frequency():
    manifest = _compile_demo()
    confirmations = [
        {
            "line_index": 0,
            "catalogue_id": "metformin-500mg-tablets",
            "prescribed_frequency_per_day": 1,
        },
        {
            "line_index": 1,
            "catalogue_id": "cefalexin-500mg-capsules",
            "prescribed_frequency_per_day": 3,
        },
    ]

    with pytest.raises(MirrorRefused, match="cannot silently change"):
        confirm_manifest(manifest, confirmations, PROFILES)


def test_routine_parser_extracts_only_bounded_numeric_assumptions():
    result = parse_routine(
        "I eat 20 minutes after iftar, finish suhoor 25 minutes before fajr, "
        "and vary by plus or minus 10 minutes"
    )

    assert result["status"] == "AWAITING_CONFIRMATION"
    assert result["routine"]["iftar_delay_min"] == 20
    assert result["routine"]["suhoor_advance_min"] == 25
    assert result["routine"]["variability_min"] == 10
    assert result["routine"]["confirmed"] is False


def test_routine_parser_flags_unquantified_taraweeh_instead_of_guessing():
    result = parse_routine("I attend Taraweeh after iftar")

    assert result["status"] == "NEEDS_CLARIFICATION"
    assert result["routine"]["unmodelled_factors"] == ["Taraweeh attendance"]
    assert result["routine"]["iftar_delay_min"] == 0
    assert result["questions"]


def test_resilience_boundary_is_exact_to_one_minute():
    profile = PROFILES["metformin_500_bd"]
    window = build_window("18:00", "05:00")
    tolerance = maximum_window_loss([profile], window)

    assert tolerance is not None
    assert solve([profile], reduced_window(window, iftar_delay_min=tolerance)).feasible
    with pytest.raises(ValueError):
        reduced_window(window, iftar_delay_min=tolerance + 1)


def test_resilience_marks_real_london_cefalexin_regimen_impossible():
    result = stress_test_month(
        [PROFILES["cefalexin_500_q8h"]],
        Calibration(city="London", method="MWL"),
        date(2026, 7, 15),
        3,
        RoutineProfile(confirmed=True),
    )

    assert result.impossible_days == 3
    assert result.robust_days == 0
    assert {day.classification for day in result.calendar} == {"IMPOSSIBLE"}


def test_clinic_autopilot_orders_impossible_review_then_clean():
    riyadh = Calibration(city="Riyadh", method="UmmAlQura")
    london = Calibration(city="London", method="MWL")
    start = date(2027, 2, 7)
    cases = [
        ClinicCase(
            "clean-1",
            "Synthetic clean case",
            riyadh,
            start,
            29,
            [PROFILES["metformin_500_bd"], PROFILES["atorvastatin_20_od"]],
        ),
        ClinicCase(
            "review-1",
            "Synthetic review case",
            riyadh,
            start,
            29,
            [PROFILES["metformin_500_bd"], PROFILES["gliclazide_mr_od"]],
        ),
        ClinicCase(
            "impossible-1",
            "Synthetic impossible case",
            london,
            date(2026, 7, 15),
            3,
            [PROFILES["cefalexin_500_q8h"]],
        ),
    ]

    result = triage_clinic(cases)

    assert [item["category"] for item in result["queue"]] == [
        "IMPOSSIBLE",
        "NEEDS_PHARMACIST",
        "CLEAN",
    ]
    assert result["notification_ready"] == ["impossible-1", "review-1"]
    assert all(
        item["brief"]["mode"] == "BOUNDED_TEMPLATE" for item in result["queue"]
    )


def test_intelligence_status_is_honest_without_photo_provider(monkeypatch):
    monkeypatch.delenv("HILAL_AI_EXTRACT_URL", raising=False)
    monkeypatch.delenv("HILAL_N8N_CLINIC_WEBHOOK_URL", raising=False)

    status = CLIENT.get("/api/intelligence/status")
    image = CLIENT.post(
        "/api/intelligence/mirror/image/compile",
        json={"image_data_url": "data:image/png;base64," + "a" * 32},
    )

    assert status.status_code == 200
    assert status.json()["rx_mirror"]["photo_provider_configured"] is False
    assert (
        status.json()["clinic_autopilot"]["notification_provider_configured"]
        is False
    )
    assert image.status_code == 503


def test_clinic_notification_refuses_without_configured_webhook(monkeypatch):
    monkeypatch.delenv("HILAL_N8N_CLINIC_WEBHOOK_URL", raising=False)
    response = CLIENT.post(
        "/api/intelligence/clinic/notify",
        json={
            "pharmacist_queue_id": "demo-pharmacy",
            "patients": [
                {
                    "case_id": "case-1",
                    "label": "Synthetic case",
                    "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
                    "start_date": "2027-02-07",
                    "days": 3,
                    "medication_ids": ["metformin_500_bd"],
                    "demo_mode": True,
                }
            ],
        },
    )

    assert response.status_code == 503
    assert "not configured" in response.json()["detail"]


def test_intelligence_api_confirmation_gate_round_trip():
    compiled = CLIENT.post(
        "/api/intelligence/mirror/compile",
        json={"text": "Metformin 500 mg twice daily"},
    )
    assert compiled.status_code == 200
    manifest = compiled.json()
    assert manifest["medication_ids"] == []

    confirmed = CLIENT.post(
        f"/api/intelligence/mirror/{manifest['manifest_id']}/confirm",
        json={
            "confirmations": [
                {
                    "line_index": 0,
                    "catalogue_id": "metformin-500mg-tablets",
                    "prescribed_frequency_per_day": 2,
                }
            ]
        },
    )

    assert confirmed.status_code == 200
    assert confirmed.json()["medication_ids"] == ["metformin_500_bd"]


def test_intelligence_api_requires_confirmed_routine():
    response = CLIENT.post(
        "/api/intelligence/resilience/scan",
        json={
            "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
            "start_date": "2027-02-07",
            "days": 3,
            "medication_ids": ["metformin_500_bd"],
            "routine": {"iftar_delay_min": 10, "confirmed": False},
        },
    )

    assert response.status_code == 422
    assert "explicitly confirmed" in response.json()["detail"]


def test_intelligence_api_keeps_unverified_profile_gate():
    response = CLIENT.post(
        "/api/intelligence/resilience/scan",
        json={
            "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
            "start_date": "2027-02-07",
            "days": 3,
            "medication_ids": ["unverified_example"],
            "routine": {"confirmed": True},
        },
    )

    assert response.status_code == 422
    assert "Solver refused" in response.json()["detail"]


def test_live_rescue_structures_a_late_recorded_administration():
    result = parse_rescue_event(
        "I took my first metformin dose 20 minutes late. "
        "It is now 90 minutes after iftar.",
        [PROFILES["metformin_500_bd"]],
    )

    assert result["status"] == "AWAITING_CONFIRMATION"
    assert result["event"]["profile_id"] == "metformin_500_bd"
    assert result["event"]["delay_min"] == 20
    assert result["event"]["current_offset_min"] == 90


def test_live_rescue_preserves_recorded_dose_and_resolves_remaining_times():
    result = recover_day(
        [PROFILES["metformin_500_bd"], PROFILES["atorvastatin_20_od"]],
        Calibration(city="Riyadh", method="UmmAlQura"),
        date(2027, 2, 7),
        [
            RescueEvent(
                kind="TAKEN",
                profile_id="metformin_500_bd",
                dose_index=0,
                delay_min=20,
                current_offset_min=90,
            )
        ],
        confirmed=True,
    )

    assert result["status"] == "RECOVERED"
    assert result["feasible"] is True
    assert result["recorded_administrations"][0]["shift_min"] == 20
    recorded = [dose for dose in result["recovered_schedule"] if dose["recorded"]]
    assert len(recorded) == 1
    assert recorded[0]["profile_id"] == "metformin_500_bd"
    assert all(
        dose["t"] >= 90 or dose["recorded"]
        for dose in result["recovered_schedule"]
    )


def test_live_rescue_refuses_to_invent_a_missed_dose_instruction():
    result = recover_day(
        [PROFILES["metformin_500_bd"]],
        Calibration(city="Riyadh", method="UmmAlQura"),
        date(2027, 2, 7),
        [RescueEvent(kind="MISSED", profile_id="metformin_500_bd", dose_index=0)],
        confirmed=True,
    )

    assert result["status"] == "PHARMACIST_REVIEW_REQUIRED"
    assert result["recovered_schedule"] is None
    assert "missed-dose" in result["reason"]


def test_live_rescue_routes_vomiting_without_running_recovery():
    parsed = parse_rescue_event(
        "I vomited after taking metformin",
        [PROFILES["metformin_500_bd"]],
    )

    assert parsed["status"] == "CLINICAL_REVIEW_REQUIRED"
    assert parsed["event"]["clinical_reason"]


def test_journey_twin_exposes_clock_time_as_six_real_hours_not_eight():
    itinerary = JourneyItinerary(
        origin_city="London",
        destination_city="Riyadh",
        departure_local="2026-07-15 16:00",
        arrival_local="2026-07-15 23:20",
        confirmed=True,
    )
    result = audit_journey(
        [PROFILES["cefalexin_500_q8h"]],
        itinerary,
        [
            JourneyDosePair(
                profile_id="cefalexin_500_q8h",
                last_dose_local="2026-07-15 15:30",
                next_dose_local="2026-07-15 23:30",
            )
        ],
    )

    check = result["checks"][0]
    assert result["status"] == "REVIEW_REQUIRED"
    assert check["wall_clock_difference_min"] == 480
    assert check["actual_elapsed_min"] == 360
    assert check["clock_error_min"] == 120
    assert check["status"] == "TOO_SOON"


def test_journey_parser_requires_confirmation_after_structuring():
    result = parse_itinerary(
        "From London 2026-07-15 16:00 to Riyadh 2026-07-15 23:20. "
        "Last cefalexin 2026-07-15 15:30. Next cefalexin 2026-07-15 23:30.",
        [PROFILES["cefalexin_500_q8h"]],
    )

    assert result["status"] == "AWAITING_CONFIRMATION"
    assert result["itinerary"]["confirmed"] is False
    assert result["dose_pairs"][0]["profile_id"] == "cefalexin_500_q8h"


def test_teach_back_awards_passport_only_for_matching_understanding():
    session = create_session(
        [PROFILES["metformin_500_bd"], PROFILES["atorvastatin_20_od"]],
        Calibration(city="Riyadh", method="UmmAlQura"),
        date(2027, 2, 7),
    )
    correct = evaluate_response(
        session,
        "Metformin twice: at iftar and suhoor. Atorvastatin once at iftar.",
    )
    wrong = evaluate_response(
        session,
        "Metformin twice: at iftar and bedtime. Atorvastatin once at iftar.",
    )

    assert correct["status"] == "UNDERSTOOD"
    assert correct["score"] == 100
    assert correct["passport"]["status"] == "TEACH_BACK_COMPLETED"
    assert wrong["status"] == "RETRY_REQUIRED"
    assert wrong["passport"] is None
    assert "TIMING_MISMATCH" in wrong["checks"][0]["issues"]


def test_teach_back_supports_arabic_schedule_language():
    session = create_session(
        [PROFILES["metformin_500_bd"], PROFILES["atorvastatin_20_od"]],
        Calibration(city="Riyadh", method="UmmAlQura"),
        date(2027, 2, 7),
    )
    result = evaluate_response(
        session,
        "ميتفورمين مرتين، عند الإفطار وعند السحور. "
        "أتورفاستاتين مرة واحدة عند الإفطار.",
    )

    assert result["status"] == "UNDERSTOOD"
    assert result["score"] == 100


def test_teach_back_routes_double_dose_language_to_review():
    session = create_session(
        [PROFILES["metformin_500_bd"]],
        Calibration(city="Riyadh", method="UmmAlQura"),
        date(2027, 2, 7),
    )
    result = evaluate_response(
        session,
        "Metformin twice at iftar and suhoor, but I will double it if I forget.",
    )

    assert result["status"] == "PHARMACIST_REVIEW_REQUIRED"
    assert result["unsafe_phrase_detected"] == "double"
    assert result["passport"] is None


def test_new_intelligence_api_round_trips_are_server_gated():
    rescue = CLIENT.post(
        "/api/intelligence/rescue/recover",
        json={
            "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
            "date": "2027-02-07",
            "medication_ids": ["metformin_500_bd"],
            "events": [
                {
                    "kind": "TAKEN",
                    "profile_id": "metformin_500_bd",
                    "dose_index": 0,
                    "delay_min": 15,
                }
            ],
            "current_offset_min": 60,
            "confirmed": True,
        },
    )
    journey = CLIENT.post(
        "/api/intelligence/journey/audit",
        json={
            "medication_ids": ["cefalexin_500_q8h"],
            "itinerary": {
                "origin_city": "London",
                "destination_city": "Riyadh",
                "departure_local": "2026-07-15 16:00",
                "arrival_local": "2026-07-15 23:20",
                "confirmed": True,
            },
            "dose_pairs": [
                {
                    "profile_id": "cefalexin_500_q8h",
                    "last_dose_local": "2026-07-15 15:30",
                    "next_dose_local": "2026-07-15 23:30",
                }
            ],
        },
    )
    session = CLIENT.post(
        "/api/intelligence/teach-back/session",
        json={
            "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
            "date": "2027-02-07",
            "medication_ids": ["metformin_500_bd"],
        },
    )
    evaluated = CLIENT.post(
        f"/api/intelligence/teach-back/{session.json()['session_id']}/evaluate",
        json={"response": "Metformin twice at iftar and suhoor."},
    )

    assert rescue.status_code == 200
    assert rescue.json()["status"] == "RECOVERED"
    assert journey.status_code == 200
    assert journey.json()["checks"][0]["actual_elapsed_min"] == 360
    assert session.status_code == 200
    assert evaluated.status_code == 200
    assert evaluated.json()["status"] == "UNDERSTOOD"
