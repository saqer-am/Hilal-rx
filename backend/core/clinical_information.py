"""Standard clinical-information pages for medicine search results.

The catalogue can identify hundreds of thousands of products, but a product
identity is not the same thing as an exact SmPC/PIL match.  This module gives
the frontend one stable section schema while preserving that distinction.
Missing source content is represented explicitly and is never inferred.
"""

from __future__ import annotations

from urllib.parse import quote_plus


MHRA_PRODUCTS_URL = "https://products.mhra.gov.uk/"
EMC_SEARCH_URL = "https://www.medicines.org.uk/emc/search"

SOURCE_BACKED = "SOURCE_BACKED_SUMMARY"
NOT_EXTRACTED = "NOT_EXTRACTED"
SOURCE_MATCH_REQUIRED = "SOURCE_MATCH_REQUIRED"

SECTION_DEFINITIONS = (
    ("uses", "Uses", "4.1"),
    ("posology_administration", "How to take it", "4.2"),
    ("food_fasting", "Food and fasting", "4.2"),
    ("contraindications", "Do not take if", "4.3"),
    ("warnings", "Warnings", "4.4"),
    ("interactions", "Interactions", "4.5"),
    ("pregnancy_breastfeeding", "Pregnancy and breastfeeding", "4.6"),
    ("side_effects", "Possible side effects", "4.8"),
)


def official_lookup(name: str) -> list[dict]:
    """Return official product-information searches, never guessed documents."""
    query = quote_plus(name)
    return [
        {
            "title": "Search MHRA Products",
            "organisation": "Medicines and Healthcare products Regulatory Agency",
            "url": f"{MHRA_PRODUCTS_URL}product?product={query}",
        },
        {
            "title": "Search electronic Medicines Compendium",
            "organisation": "electronic Medicines Compendium (emc)",
            "url": f"{EMC_SEARCH_URL}?q={query}",
        },
    ]


def official_documents(name: str, sources: list[dict]) -> dict:
    """The frontend's source section, present for every medicine page."""
    exact_match = bool(sources)
    return {
        "id": "official_documents",
        "title": "Official documents",
        "status": (
            "EXACT_PRODUCT_SOURCE_LINKED"
            if exact_match
            else "SOURCE_MATCH_REQUIRED"
        ),
        "exact_match": exact_match,
        "documents": sources,
        "search_links": official_lookup(name),
        "notice": (
            "These documents are linked to the selected exact product."
            if exact_match
            else "No exact SmPC/PIL is linked yet. Use the official searches and "
            "confirm the strength, formulation, manufacturer and product licence."
        ),
    }


def _as_items(value: object) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [item for item in value if isinstance(item, str) and item.strip()]
    return []


def _section(
    section_id: str,
    title: str,
    smpc_section: str,
    items: list[str],
    *,
    source: dict | None,
    missing_status: str,
) -> dict:
    available = bool(items)
    return {
        "id": section_id,
        "title": title,
        "smpc_section": smpc_section,
        "status": SOURCE_BACKED if available else missing_status,
        "available": available,
        "items": items,
        # A linked exact-product document remains useful even when HILAL has
        # not extracted a local summary for this section. The frontend can
        # send the user to the source without presenting generated content.
        "source": source,
        "unavailable_reason": (
            None
            if available
            else (
                "This section has not been extracted from the linked exact-product "
                "document. Open the official source; HILAL will not invent it."
                if missing_status == NOT_EXTRACTED
                else "An exact-product SmPC/PIL has not been linked to this catalogue record."
            )
        ),
    }


def _curated_items(medicine: dict, section_id: str) -> list[str]:
    explicit = _as_items(medicine.get("clinical_sections", {}).get(section_id))
    if explicit:
        return explicit

    # These fields already carry exact-product source metadata in medicines.json.
    # Do not heuristically reclassify warning text as a contraindication,
    # interaction, side effect, or indication.
    if section_id == "posology_administration":
        return _as_items(medicine.get("label_context")) + _as_items(
            medicine.get("administration_guidance")
        )
    if section_id == "food_fasting":
        return _as_items(medicine.get("food_guidance"))
    if section_id == "warnings":
        return _as_items(medicine.get("warnings"))
    return []


def curated_clinical_information(medicine: dict) -> dict:
    sources = medicine.get("sources", [])
    primary_source = sources[0] if sources else None
    sections = [
        _section(
            section_id,
            title,
            smpc_section,
            _curated_items(medicine, section_id),
            source=primary_source,
            missing_status=NOT_EXTRACTED,
        )
        for section_id, title, smpc_section in SECTION_DEFINITIONS
    ]
    available_count = sum(section["available"] for section in sections)
    return {
        "medicine_id": medicine["id"],
        "display_name": medicine["display_name"],
        "exact_product_selected": True,
        "document_match_status": "EXACT_PRODUCT_SOURCE_LINKED",
        "content_status": (
            "COMPLETE" if available_count == len(sections) else "PARTIAL"
        ),
        "available_sections": available_count,
        "total_sections": len(sections),
        "sections": sections,
        "sources": sources,
        "official_documents": official_documents(
            medicine["display_name"], sources
        ),
        "official_lookup": official_lookup(medicine["display_name"]),
        "prescription_boundary": (
            "Label information is reference information, not a personal dose "
            "recommendation. The prescriber's directions remain authoritative."
        ),
        "solver_boundary": (
            "Clinical display content never becomes a HILAL timing rule without "
            "a separately pharmacist-verified constraint profile."
        ),
    }


def unmatched_clinical_information(
    *,
    medicine_id: str,
    display_name: str,
    catalogue_source: str,
    concept_class: str | None = None,
) -> dict:
    sections = [
        _section(
            section_id,
            title,
            smpc_section,
            [],
            source=None,
            missing_status=SOURCE_MATCH_REQUIRED,
        )
        for section_id, title, smpc_section in SECTION_DEFINITIONS
    ]
    exact_product = concept_class in {"AMP", "AMPP"} if concept_class else True
    return {
        "medicine_id": medicine_id,
        "display_name": display_name,
        "catalogue_source": catalogue_source,
        "exact_product_selected": exact_product,
        "document_match_status": "SOURCE_MATCH_REQUIRED",
        "content_status": "UNAVAILABLE",
        "available_sections": 0,
        "total_sections": len(sections),
        "sections": sections,
        "sources": [],
        "official_documents": official_documents(display_name, []),
        "official_lookup": official_lookup(display_name),
        "prescription_boundary": (
            "No clinical directions are available from this identity record. "
            "Follow the prescription and exact product leaflet."
        ),
        "solver_boundary": (
            "This catalogue record is not solver eligible. An exact source and "
            "a separately pharmacist-verified constraint profile are required."
        ),
    }
