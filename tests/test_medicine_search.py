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


def test_unsigned_cefalexin_card_visibly_shows_the_gate():
    medicine = client.get("/api/medicines/cefalexin-500mg-capsules").json()
    assert medicine["verification_status"] == "PHARMACIST_VERIFY"
    assert medicine["solver_profile_status"] == "PHARMACIST_VERIFY"
    assert medicine["solver_eligible"] is False


def test_source_backed_candidate_still_cannot_solve():
    response = client.post(
        "/api/case",
        json={"medication_ids": ["cefalexin_500_q8h"], "demo_mode": True},
    )
    assert response.status_code == 422
    assert "unverified" in response.text.lower()


def test_every_catalogue_entry_has_real_source_metadata():
    medicines = load_medicines()
    assert len(medicines) >= 10
    for medicine in medicines.values():
        assert medicine["sources"]
        assert medicine["source_reviewed_at"] == "2026-07-13"
        assert all(
            source["url"].startswith("https://www.medicines.org.uk/")
            for source in medicine["sources"]
        )
