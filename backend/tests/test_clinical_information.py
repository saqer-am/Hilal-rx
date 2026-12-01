"""Clinical pages are consistent and never fill unmatched source sections."""

from fastapi.testclient import TestClient

from api.main import app
from core.clinical_information import (
    SECTION_DEFINITIONS,
    SOURCE_BACKED,
    SOURCE_MATCH_REQUIRED,
    unmatched_clinical_information,
)
from core.medicine_catalog import load_medicines


client = TestClient(app)
EXPECTED_SECTIONS = [definition[0] for definition in SECTION_DEFINITIONS]


def test_every_curated_medicine_has_the_same_clinical_page_shape():
    for medicine_id in load_medicines():
        response = client.get(f"/api/medicines/{medicine_id}/clinical")
        assert response.status_code == 200
        page = response.json()
        assert [section["id"] for section in page["sections"]] == EXPECTED_SECTIONS
        assert page["total_sections"] == len(EXPECTED_SECTIONS)
        assert page["document_match_status"] == "EXACT_PRODUCT_SOURCE_LINKED"
        assert page["sources"][0]["url"].startswith("https://")
        assert page["official_documents"]["exact_match"] is True
        assert page["official_documents"]["documents"]
        assert page["content_status"] == "COMPLETE"
        assert page["available_sections"] == len(EXPECTED_SECTIONS)
        assert all(section["status"] == SOURCE_BACKED for section in page["sections"])


def test_curated_page_exposes_all_reviewed_content():
    page = client.get(
        "/api/medicines/metformin-500mg-tablets/clinical"
    ).json()
    sections = {section["id"]: section for section in page["sections"]}

    assert sections["posology_administration"]["status"] == SOURCE_BACKED
    assert sections["food_fasting"]["status"] == SOURCE_BACKED
    assert sections["warnings"]["status"] == SOURCE_BACKED
    assert sections["uses"]["available"] is True
    assert sections["uses"]["items"]
    assert sections["uses"]["unavailable_reason"] is None
    assert sections["uses"]["source"]["url"].startswith("https://")
    assert page["solver_eligible"] is True
    assert page["solver_profile_status"] == "SOURCE_REVIEWED"


def test_unmatched_identity_has_all_sections_but_no_invented_content():
    page = unmatched_clinical_information(
        medicine_id="nhs-dmd:123",
        display_name="Example 500mg tablets",
        catalogue_source="NHS_DMD",
        concept_class="AMP",
    )

    assert page["exact_product_selected"] is True
    assert page["document_match_status"] == "SOURCE_MATCH_REQUIRED"
    assert [section["id"] for section in page["sections"]] == EXPECTED_SECTIONS
    assert all(section["status"] == SOURCE_MATCH_REQUIRED for section in page["sections"])
    assert all(section["items"] == [] for section in page["sections"])
    assert all(link["url"].startswith("https://") for link in page["official_lookup"])
    assert page["official_documents"]["exact_match"] is False
    assert page["official_documents"]["documents"] == []
    assert len(page["official_documents"]["search_links"]) == 2


def test_generic_concept_requires_exact_product_selection():
    page = unmatched_clinical_information(
        medicine_id="nhs-dmd:456",
        display_name="Example medicine",
        catalogue_source="NHS_DMD",
        concept_class="VTM",
    )
    assert page["exact_product_selected"] is False


def test_regular_detail_embeds_the_clinical_page_for_lovable():
    detail = client.get("/api/medicines/flucloxacillin-500mg-capsules").json()
    assert detail["clinical_information_url"].endswith("/clinical")
    assert detail["clinical_information"]["medicine_id"] == detail["id"]


def test_unknown_clinical_page_is_404():
    assert client.get("/api/medicines/not-real/clinical").status_code == 404
