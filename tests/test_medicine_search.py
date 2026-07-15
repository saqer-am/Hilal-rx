"""The medicine catalogue is useful without becoming a solver bypass."""

from fastapi.testclient import TestClient

from api.main import app
from core.medicine_catalog import load_medicines

client = TestClient(app)


def test_search_autocompletes_generic_name():
    response = client.get("/api/medicines/search", params={"q": "met"})
    assert response.status_code == 200
    results = response.json()["results"]
    assert results[0]["id"] == "metformin-500mg-tablets"


def test_search_accepts_alternate_spelling():
    response = client.get("/api/medicines/search", params={"q": "cephalexin"})
    assert response.status_code == 200
    assert response.json()["results"][0]["id"] == "cefalexin-500mg-capsules"


def test_detail_contains_source_and_safety_content():
    response = client.get("/api/medicines/flucloxacillin-500mg-capsules")
    assert response.status_code == 200
    medicine = response.json()
    assert medicine["sources"][0]["url"].startswith("https://")
    assert "meal" in medicine["food_guidance"].lower()
    assert medicine["warnings"]
    assert "Follow the prescription" in medicine["clinical_notice"]


def test_unknown_medicine_is_404():
    assert client.get("/api/medicines/not-real").status_code == 404


def test_source_reviewed_cefalexin_card_shows_eligible_provenance():
    medicine = client.get("/api/medicines/cefalexin-500mg-capsules").json()
    assert medicine["verification_status"] == "SOURCE_REVIEWED"
    assert medicine["solver_profile_status"] == "SOURCE_REVIEWED"
    assert medicine["solver_eligible"] is True
    assert "not pharmacist-countersigned" in medicine["provenance_note"]


def test_source_reviewed_cefalexin_reaches_solver_without_gate_refusal():
    response = client.post(
        "/api/case",
        json={"medication_ids": ["cefalexin_500_q8h"], "demo_mode": False},
    )
    assert response.status_code == 200
    assert response.json()["fit_status"] == "IMPOSSIBLE"


def test_every_catalogue_entry_has_real_source_metadata():
    medicines = load_medicines()
    assert len(medicines) >= 48
    for medicine in medicines.values():
        assert medicine["sources"]
        assert medicine["source_reviewed_at"] == "2026-07-14"
        assert medicine["clinical_sections"]
        assert any(
            source["document_type"] == "SmPC"
            and source["url"].startswith(
                "https://www.medicines.org.uk/emc/product/"
            )
            for source in medicine["sources"]
        )
        assert all(
            source["url"].startswith("https://www.medicines.org.uk/")
            for source in medicine["sources"]
        )


def test_new_curated_content_does_not_bypass_solver_verification():
    for medicine_id in (
        "nitrofurantoin-100mg-pr-capsules-glenmark",
        "empagliflozin-10mg-tablets-jardiance",
        "beclometasone-qvar-mdi-100microgram",
    ):
        medicine = client.get(f"/api/medicines/{medicine_id}").json()
        assert medicine["clinical_information"]["content_status"] == "COMPLETE"
        assert medicine["clinical_information"]["available_sections"] == 8
        assert medicine["verification_status"] == "PHARMACIST_VERIFY"
        assert medicine["solver_profile_id"] is None
        assert medicine["solver_eligible"] is False
