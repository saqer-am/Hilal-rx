"""The medicine catalogue is useful without becoming a solver bypass."""

from datetime import date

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


def test_interaction_products_are_linked_to_source_reviewed_profiles():
    expected = {
        "levothyroxine-100microgram-tablets": "levothyroxine_100_od",
        "calceos-500mg-400iu-chewable-tablets": "calceos_500_400_bd",
    }
    for medicine_id, profile_id in expected.items():
        medicine = client.get(f"/api/medicines/{medicine_id}").json()
        assert medicine["solver_profile_id"] == profile_id
        assert medicine["solver_profile_status"] == "SOURCE_REVIEWED"
        assert medicine["solver_eligible"] is True
        assert medicine["sources"][0]["url"].startswith(
            "https://www.medicines.org.uk/emc/product/"
        )


def test_every_catalogue_entry_has_real_source_metadata():
    medicines = load_medicines()
    assert len(medicines) >= 80
    for medicine in medicines.values():
        assert medicine["sources"]
        reviewed_at = date.fromisoformat(medicine["source_reviewed_at"])
        assert reviewed_at <= date.today()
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


def test_latest_smpc_expansion_remains_reference_only():
    medicine_ids = (
        "glucophage-sr-500mg-prolonged-release-tablets",
        "gliclazide-80mg-tablets-flamingo",
        "doxadura-xl-4mg-prolonged-release-tablets",
        "famotidine-40mg-film-coated-tablets-genus",
        "loratadine-10mg-tablets-ranbaxy",
        "histallay-120mg-film-coated-tablets",
        "duloxetine-60mg-gastro-resistant-capsules-amarox",
        "amitriptyline-10mg-film-coated-tablets-strides",
        "pradaxa-150mg-hard-capsules",
        "methotrexate-2-5mg-tablets-morningside",
        "rybelsus-7mg-tablets",
        "cellcept-500mg-film-coated-tablets",
        "advagraf-1mg-prolonged-release-hard-capsules",
        "madopar-100mg-25mg-hard-capsules",
        "brancico-xl-300mg-prolonged-release-tablets",
        "ferrous-sulfate-200mg-film-coated-tablets",
        "allopurinol-100mg-tablets",
        "azathioprine-50mg-film-coated-tablets",
    )

    for medicine_id in medicine_ids:
        medicine = client.get(f"/api/medicines/{medicine_id}/clinical").json()
        assert medicine["content_status"] == "COMPLETE"
        assert medicine["available_sections"] == 8
        assert medicine["document_match_status"] == "EXACT_PRODUCT_SOURCE_LINKED"
        assert medicine["verification_status"] == "PHARMACIST_VERIFY"
        assert medicine["solver_profile_id"] is None
        assert medicine["solver_eligible"] is False
