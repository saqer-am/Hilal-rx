from fastapi.testclient import TestClient

from api.main import app


c = TestClient(app)


def test_evidence_manifest_is_truthful_and_runnable():
    response = c.get("/api/evidence/manifest")
    assert response.status_code == 200
    out = response.json()

    assert out["project"]["name"] == "HILAL Rx"
    assert out["model_boundary"]["safety_decisions_use_generative_ai"] is False
    assert out["provenance"]["counts"]["VERIFIED"] == 0
    assert out["provenance"]["solver_eligible_count"] >= 4
    assert "unverified_example" in out["provenance"]["solver_blocked_profiles"]

    scenarios = {item["id"]: item for item in out["demo_scenarios"]}
    assert set(scenarios) == {"clean", "review", "impossible"}
    assert scenarios["impossible"]["demo_mode"] is False
    assert scenarios["impossible"]["medication_ids"] == ["cefalexin_500_q8h"]
    assert all(item["evidence_endpoint"].startswith("/api/") for item in out["engines"])


def test_typed_mirror_does_not_claim_a_model_ran():
    status = c.get("/api/intelligence/status")
    assert status.status_code == 200
    assert status.json()["rx_mirror"]["mode"] == "BOUNDED_RULE_COMPILER"

    response = c.post(
        "/api/intelligence/mirror/compile",
        json={"text": "Metformin 500 mg twice daily with food"},
    )
    assert response.status_code == 200
    out = response.json()
    assert out["agent_mode"] == "BOUNDED_RULE_COMPILER"
    assert "Automated interpretation" in out["notice"]
    assert "AI interpretation" not in out["notice"]
