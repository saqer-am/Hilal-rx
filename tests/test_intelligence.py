from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from core.adhan import Calibration
from core.clinic import ClinicCase, triage_clinic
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
from core.window import build_window


PROFILES = load_profiles()
MEDICINES = load_medicines()
CLIENT = TestClient(app)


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
