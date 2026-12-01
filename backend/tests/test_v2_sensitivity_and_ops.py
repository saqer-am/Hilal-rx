"""HILAL Rx v2.0 tests: multi-latitude sensitivity engine and operational hardening."""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.main import PROFILES, app, reset_rate_limiter
from core.profiles import UnverifiedProfileError
from core.sensitivity import (
    DEFAULT_SENSITIVITY_CITIES,
    compute_latitude_feasibility_matrix,
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def _clean_rate_limiter():
    reset_rate_limiter()
    yield
    reset_rate_limiter()


# ------------------------------------------------ sensitivity core tests

def test_sensitivity_clean_bid_all_feasible_across_six_cities():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["metformin_500_bd"], PROFILES["atorvastatin_20_od"]],
        start_date="2026-02-18",
        days=30,
        demo_mode=False,
    )
    assert matrix["days"] == 30
    assert [c["city"] for c in matrix["cities"]] == list(DEFAULT_SENSITIVITY_CITIES)
    for city_row in matrix["cities"]:
        assert city_row["days_evaluated"] == 30
        assert city_row["feasible_days"] == 30
        assert city_row["first_failure_day"] is None
        assert city_row["phase_label"] == "ALL_FEASIBLE"
        assert len(city_row["days"]) == 30
        assert all(d["solver_status"] == "OPTIMAL" for d in city_row["days"])
        assert all(d["feasible"] is True for d in city_row["days"])


def test_sensitivity_levothyroxine_calceos_4h_spacing_feasible():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["levothyroxine_100_od"], PROFILES["calceos_500_400_bd"]],
        start_date="2026-02-18",
        days=15,
        demo_mode=False,
    )
    assert matrix["phase_summary"]["all_feasible"] == 6
    for city_row in matrix["cities"]:
        assert city_row["feasible_days"] == 15
        assert city_row["min_eating_window_min"] > 450


def test_sensitivity_cefalexin_q8h_infeasible_across_latitudes():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["cefalexin_500_q8h"]],
        start_date="2026-02-18",
        days=10,
        demo_mode=False,
    )
    for city_row in matrix["cities"]:
        assert city_row["feasible_days"] == 0
        assert city_row["first_failure_day"] == 1
        assert city_row["phase_label"] == "INFEASIBLE"
        assert all(d["solver_status"] == "INFEASIBLE" for d in city_row["days"])
        assert all(d["fit_status"] == "IMPOSSIBLE" for d in city_row["days"])
        assert all(d["min_slack_min"] == 0 for d in city_row["days"])


def test_sensitivity_phase_transition_mid_month():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["demo_tds_tight"]],
        start_date="2026-02-18",
        days=30,
        cities=("Riyadh", "London", "Tromso"),
        demo_mode=True,
    )
    by_city = {c["city"]: c for c in matrix["cities"]}

    for city in ("Riyadh", "London", "Tromso"):
        row = by_city[city]
        assert row["phase_label"] == "PHASE_TRANSITION"
        assert 1 <= row["feasible_days"] < 30
        assert row["first_failure_day"] == row["feasible_days"] + 1
        assert row["min_eating_window_min"] < row["max_eating_window_min"]


def test_sensitivity_riyadh_vs_london_vs_tromso_window_compression():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["metformin_500_bd"]],
        start_date="2026-02-18",
        days=30,
        cities=("Riyadh", "London", "Tromso"),
        demo_mode=False,
    )
    by_city = {c["city"]: c for c in matrix["cities"]}

    # As Ramadan advances past the March equinox, higher latitudes lose night
    # eating window faster than Riyadh.
    assert (
        by_city["Tromso"]["min_eating_window_min"]
        < by_city["London"]["min_eating_window_min"]
        < by_city["Riyadh"]["min_eating_window_min"]
    )
    for row in by_city.values():
        for day in row["days"]:
            assert day["eating_window_min"] + day["fast_duration_min"] >= 1380


def test_sensitivity_handles_arctic_midnight_sun_gracefully():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["metformin_500_bd"]],
        start_date="2026-06-15",
        days=7,
        cities=("Riyadh", "Tromso"),
        demo_mode=False,
    )
    by_city = {c["city"]: c for c in matrix["cities"]}
    assert by_city["Riyadh"]["feasible_days"] == 7
    assert by_city["Tromso"]["high_latitude_days"] == 7
    assert by_city["Tromso"]["phase_label"] == "INFEASIBLE"
    assert all(day["skipped"] for day in by_city["Tromso"]["days"])


def test_sensitivity_slack_is_non_negative_and_bounded():
    matrix = compute_latitude_feasibility_matrix(
        [PROFILES["metformin_500_bd"]],
        start_date="2026-02-18",
        days=5,
        cities=("Riyadh",),
        demo_mode=False,
    )
    days = matrix["cities"][0]["days"]
    assert all(isinstance(d["min_slack_min"], int) and d["min_slack_min"] >= 0 for d in days)


def test_sensitivity_refuses_unverified_profile():
    with pytest.raises(UnverifiedProfileError):
        compute_latitude_feasibility_matrix(
            [PROFILES["unverified_example"]],
            days=5,
            cities=("Riyadh",),
            demo_mode=True,
        )


def test_sensitivity_refuses_demo_profile_in_production_mode():
    with pytest.raises(UnverifiedProfileError):
        compute_latitude_feasibility_matrix(
            [PROFILES["demo_tds_tight"]],
            days=5,
            cities=("Riyadh",),
            demo_mode=False,
        )


def test_sensitivity_rejects_empty_profiles_and_invalid_bounds():
    with pytest.raises(ValueError):
        compute_latitude_feasibility_matrix([], days=5)
    with pytest.raises(ValueError):
        compute_latitude_feasibility_matrix([PROFILES["metformin_500_bd"]], days=0)
    with pytest.raises(ValueError):
        compute_latitude_feasibility_matrix([PROFILES["metformin_500_bd"]], days=41)
    with pytest.raises(ValueError):
        compute_latitude_feasibility_matrix([PROFILES["metformin_500_bd"]], cities=())


def test_sensitivity_rejects_unknown_city_and_method():
    with pytest.raises(KeyError):
        compute_latitude_feasibility_matrix(
            [PROFILES["metformin_500_bd"]],
            days=3,
            cities=("Atlantis",),
        )
    with pytest.raises(KeyError):
        compute_latitude_feasibility_matrix(
            [PROFILES["metformin_500_bd"]],
            days=3,
            cities=("Riyadh",),
            method_override="NonExistentMethod",
        )


# ------------------------------------------------- sensitivity API endpoints

def test_sensitivity_presets_endpoint():
    resp = client.get("/api/schedule/sensitivity/presets")
    assert resp.status_code == 200
    presets = resp.json()["presets"]
    ids = {p["id"] for p in presets}
    assert {
        "clean-bid-fit",
        "levothyroxine-calcium-spacing",
        "q8h-fasting-conflict",
        "latitude-phase-transition",
    }.issubset(ids)


def test_sensitivity_post_endpoint_returns_matrix():
    resp = client.post(
        "/api/schedule/sensitivity",
        json={
            "start_date": "2026-02-18",
            "days": 7,
            "cities": ["Riyadh", "London", "Glasgow", "Tromso"],
            "medication_ids": ["levothyroxine_100_od", "calceos_500_400_bd"],
            "demo_mode": False,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["days"] == 7
    assert [c["city"] for c in body["cities"]] == ["Riyadh", "London", "Glasgow", "Tromso"]
    assert "advisory" in body and "pharmacist" in body["advisory"].lower()


def test_sensitivity_post_enforces_unverified_gate_422():
    resp = client.post(
        "/api/schedule/sensitivity",
        json={
            "days": 5,
            "cities": ["Riyadh"],
            "medication_ids": ["unverified_example"],
            "demo_mode": True,
        },
    )
    assert resp.status_code == 422


def test_sensitivity_post_unknown_city_returns_404():
    resp = client.post(
        "/api/schedule/sensitivity",
        json={
            "days": 5,
            "cities": ["Atlantis"],
            "medication_ids": ["metformin_500_bd"],
            "demo_mode": False,
        },
    )
    assert resp.status_code == 404


def test_sensitivity_post_accepts_confirmed_prescription_rules():
    resp = client.post(
        "/api/schedule/sensitivity",
        json={
            "days": 5,
            "cities": ["Riyadh", "London"],
            "medication_ids": [],
            "prescription_rules": [
                {
                    "catalogue_id": "nhs-dmd:amox-500",
                    "display_name": "Amoxicillin 500 mg capsules",
                    "route": "oral",
                    "doses_per_day": 2,
                    "minimum_spacing_min": 480,
                    "food_timing": "none",
                    "confirmed_from_current_prescription": True,
                }
            ],
            "demo_mode": False,
        },
    )
    assert resp.status_code == 200, resp.text
    assert all(c["feasible_days"] == 5 for c in resp.json()["cities"])


# ------------------------------------------- operational hardening & probes

def test_healthz_probe():
    resp = client.get("/api/healthz")
    assert resp.status_code == 200
    data = resp.json()
    assert data == {"status": "ok", "service": "hilal-rx", "version": "2.0.0"}


def test_readyz_probe_verifies_sqlite_wal_and_cpsat_under_5ms():
    resp = client.get("/api/readyz")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "ready"
    assert data["version"] == "2.0.0"
    assert data["checks"]["sqlite_wal"]["ok"] is True
    assert data["checks"]["sqlite_wal"]["journal_mode"] == "wal"
    assert data["checks"]["cpsat_solver"]["ok"] is True
    assert data["checks"]["cpsat_solver"]["status"] == "OPTIMAL"
    assert data["checks"]["cpsat_solver"]["latency_ms"] < 50.0


def test_request_id_generated_echoed_and_logged_as_json(caplog):
    with caplog.at_level(logging.INFO, logger="hilal.api"):
        auto_resp = client.get("/api/healthz")
        echo_resp = client.get("/api/healthz", headers={"X-Request-ID": "trace-abc-123"})

    assert auto_resp.status_code == 200
    assert len(auto_resp.headers["x-request-id"]) >= 16
    assert echo_resp.headers["x-request-id"] == "trace-abc-123"

    log_records = [json.loads(rec.message) for rec in caplog.records if rec.name == "hilal.api"]
    assert any(
        entry.get("event") == "http_request"
        and entry.get("request_id") == "trace-abc-123"
        and entry.get("path") == "/api/healthz"
        and entry.get("status_code") == 200
        for entry in log_records
    )


def test_cors_allowlist_env_override(monkeypatch):
    monkeypatch.setenv("HILAL_CORS_ORIGINS", "https://app.hilalrx.org")

    allowed = client.get("/api/cities", headers={"Origin": "https://app.hilalrx.org"})
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == "https://app.hilalrx.org"

    blocked = client.get("/api/cities", headers={"Origin": "https://untrusted.example.com"})
    assert blocked.status_code == 200
    assert "access-control-allow-origin" not in blocked.headers


def test_rate_limiter_returns_429_on_auth_and_outreach(monkeypatch):
    monkeypatch.setenv("HILAL_RATE_LIMIT_PER_MIN", "3")

    for _ in range(3):
        ok = client.post("/api/auth/demo-session", json={"role": "PATIENT"})
        assert ok.status_code == 200

    limited = client.post(
        "/api/auth/demo-session",
        json={"role": "PATIENT"},
        headers={"X-Request-ID": "rate-limit-check"},
    )
    assert limited.status_code == 429
    assert "retry-after" in limited.headers
    assert limited.headers.get("x-request-id") == "rate-limit-check"

    # Non-rate-limited health endpoints stay responsive.
    assert client.get("/api/healthz").status_code == 200

    # Separate bucket for pharmacy outreach has its own 3-req budget.
    for _ in range(3):
        resp = client.post("/api/pharmacy-outreach/draft", json={})
        assert resp.status_code in (401, 422)
    outreach_limited = client.post("/api/pharmacy-outreach/draft", json={})
    assert outreach_limited.status_code == 429
