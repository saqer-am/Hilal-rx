"""Searchable medicine catalogue with curated, NHS, and SFDA layers.

National catalogue records establish product identity. They never become
solver constraints automatically. Provenance badges are derived from linked
constraint profiles. Exact-product source review is solver-eligible;
pharmacist verification remains a higher tier.
"""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.clinical_information import (
    curated_clinical_information,
    unmatched_clinical_information,
)
from core.medicine_catalog import load_medicines, search_medicines
from core.nhs_catalog import NHS_DMD_SOURCE_URL, NhsDmdCache
from core.profiles import Status, load_profiles
from core.sfda_catalog import SFDA_PUBLIC_LIST, SfdaCache

router = APIRouter(prefix="/api/medicines", tags=["medicines"])

CATALOGUE = load_medicines()
PROFILES = load_profiles()
NHS_CACHE = NhsDmdCache()
SFDA_CACHE = SfdaCache()


def _verification(medicine: dict) -> dict:
    profile_id = medicine.get("solver_profile_id")
    profile = PROFILES.get(profile_id) if profile_id else None
    profile_status = profile.status.value if profile else None
    eligible = bool(profile and profile.solver_eligible)
    return {
        "verification_status": (
            profile.status.value if profile else Status.PHARMACIST_VERIFY.value
        ),
        "solver_eligible": eligible,
        "solver_profile_id": profile_id,
        "solver_profile_status": profile_status,
        "verification_note": (
            profile.provenance_note
            if profile
            else "No eligible label-constraint profile is linked."
        ),
        "provenance_note": (
            profile.provenance_note
            if profile
            else "No eligible label-constraint profile is linked."
        ),
    }


def _card(medicine: dict) -> dict:
    return {
        "id": medicine["id"],
        "generic_name": medicine["generic_name"],
        "display_name": medicine["display_name"],
        "route": medicine["route"],
        "form": medicine["form"],
        "strengths": medicine["strengths"],
        "food_guidance": medicine["food_guidance"],
        "catalogue_source": "CURATED",
        "clinical_information_url": f"/api/medicines/{medicine['id']}/clinical",
        "clinical_document_status": "EXACT_PRODUCT_SOURCE_LINKED",
        **_verification(medicine),
    }


def _strength(product: dict) -> str:
    return " ".join(
        part
        for part in (product.get("strength", ""), product.get("strength_unit", ""))
        if part
    )


def _sfda_card(product: dict) -> dict:
    strength = _strength(product)
    trade_name = product.get("trade_name") or product.get("scientific_name")
    return {
        "id": product["id"],
        "generic_name": product.get("scientific_name", ""),
        "display_name": " ".join(part for part in (trade_name, strength) if part),
        "route": product.get("route", ""),
        "form": product.get("form", ""),
        "strengths": [strength] if strength else [],
        "food_guidance": (
            "Not supplied by the SFDA registration catalogue. Check the "
            "product SPC/PIL and the prescription."
        ),
        "catalogue_source": "SFDA",
        "clinical_information_url": f"/api/medicines/{product['id']}/clinical",
        "clinical_document_status": "SOURCE_MATCH_REQUIRED",
        "registration_status": product.get("source_status", "SFDA_REGISTERED"),
        "verification_status": Status.PHARMACIST_VERIFY.value,
        "solver_eligible": False,
        "solver_profile_id": None,
        "solver_profile_status": None,
        "verification_note": (
            "SFDA registration verifies product identity, not a HILAL timing "
            "rule. Pharmacist verification is required before solving."
        ),
    }


def _nhs_card(product: dict) -> dict:
    medicine_id = f"nhs-dmd:{product['dmd_id']}"
    return {
        "id": medicine_id,
        "generic_name": product["name"],
        "display_name": product["name"],
        "route": "",
        "form": "",
        "strengths": [],
        "concept_class": product["concept_class"],
        "dmd_id": product["dmd_id"],
        "food_guidance": (
            "Not supplied by dm+d. Check the exact product SPC/PIL and the "
            "prescription."
        ),
        "catalogue_source": "NHS_DMD",
        "clinical_information_url": f"/api/medicines/{medicine_id}/clinical",
        "clinical_document_status": "SOURCE_MATCH_REQUIRED",
        "registration_status": product.get("source_status", "NHS_DMD"),
        "verification_status": Status.PHARMACIST_VERIFY.value,
        "solver_eligible": False,
        "solver_profile_id": None,
        "solver_profile_status": None,
        "verification_note": (
            "dm+d verifies NHS product identity, not a HILAL timing rule. "
            "Pharmacist verification is required before solving."
        ),
    }


def _clinical_information(medicine_id: str) -> dict:
    medicine = CATALOGUE.get(medicine_id)
    if medicine:
        return {
            **curated_clinical_information(medicine),
            **_verification(medicine),
        }

    if medicine_id.startswith("nhs-dmd:"):
        product = NHS_CACHE.get(medicine_id)
        if not product:
            raise HTTPException(404, "medicine not found")
        card = _nhs_card(product)
        return {
            **unmatched_clinical_information(
                medicine_id=medicine_id,
                display_name=product["name"],
                catalogue_source="NHS_DMD",
                concept_class=product.get("concept_class"),
            ),
            "concept_class": product.get("concept_class"),
            "dmd_id": product["dmd_id"],
            "verification_status": card["verification_status"],
            "solver_eligible": card["solver_eligible"],
            "solver_profile_id": card["solver_profile_id"],
            "solver_profile_status": card["solver_profile_status"],
            "verification_note": card["verification_note"],
        }

    product = SFDA_CACHE.get(medicine_id)
    if not product:
        raise HTTPException(404, "medicine not found")
    card = _sfda_card(product)
    return {
        **unmatched_clinical_information(
            medicine_id=medicine_id,
            display_name=card["display_name"],
            catalogue_source="SFDA",
        ),
        "verification_status": card["verification_status"],
        "solver_eligible": card["solver_eligible"],
        "solver_profile_id": card["solver_profile_id"],
        "solver_profile_status": card["solver_profile_status"],
        "verification_note": card["verification_note"],
    }


@router.get("/search")
def search(
    q: str = Query(..., min_length=1, max_length=80),
    limit: int = Query(10, ge=1, le=50),
    catalogue: str = Query("all"),
):
    if catalogue not in {"all", "curated", "nhs", "sfda"}:
        raise HTTPException(422, "catalogue must be all, curated, nhs, or sfda")

    results: list[dict] = []
    if catalogue in {"all", "curated"}:
        curated = search_medicines(CATALOGUE, q, limit=limit)
        results.extend(_card(medicine) for medicine in curated)
    if catalogue in {"all", "nhs"} and len(results) < limit:
        products = NHS_CACHE.search(q, limit=limit - len(results))
        results.extend(_nhs_card(product) for product in products)
    if catalogue in {"all", "sfda"} and len(results) < limit:
        products = SFDA_CACHE.search(q, limit=limit - len(results))
        results.extend(_sfda_card(product) for product in products)

    return {
        "query": q,
        "catalogue": catalogue,
        "count": len(results),
        "results": results,
        "sources": {
            "curated_count": len(CATALOGUE),
            "nhs": NHS_CACHE.status(),
            "sfda": SFDA_CACHE.status(),
        },
    }


@router.get("/catalogue/status")
def catalogue_status():
    return {
        "curated": {
            "ready": True,
            "count": len(CATALOGUE),
            "content": (
                "Complete eight-section clinical summaries for manually "
                "reviewed exact products"
            ),
        },
        "nhs": NHS_CACHE.status(),
        "sfda": SFDA_CACHE.status(),
        "solver_rule": (
            "Only exact-product SOURCE_REVIEWED label constraints or independently "
            "VERIFIED profiles may solve. NHS/SFDA catalogue inclusion does not bypass "
            "this gate."
        ),
    }


@router.get("/{medicine_id}/clinical")
def medicine_clinical_information(medicine_id: str):
    """A stable, exact-source-aware clinical page for the frontend."""
    return _clinical_information(medicine_id)


@router.get("/{medicine_id}")
def medicine_detail(medicine_id: str):
    medicine = CATALOGUE.get(medicine_id)
    if medicine:
        return {
            **medicine,
            "catalogue_source": "CURATED",
            **_verification(medicine),
            "clinical_information_url": f"/api/medicines/{medicine_id}/clinical",
            "clinical_information": _clinical_information(medicine_id),
            "clinical_notice": (
                "Reference information only. Follow the prescription. HILAL "
                "does not select a dose, diagnose, or replace a prescriber or "
                "pharmacist."
            ),
        }

    if medicine_id.startswith("nhs-dmd:"):
        product = NHS_CACHE.get(medicine_id)
        if not product:
            raise HTTPException(404, "medicine not found")
        return {
            **_nhs_card(product),
            "nhs_dmd": product,
            "clinical_information": _clinical_information(medicine_id),
            "warnings": [],
            "administration_guidance": (
                "Follow the prescription and the exact product's approved SPC/PIL."
            ),
            "sources": [
                {
                    "title": "NHS dictionary of medicines and devices (dm+d)",
                    "organisation": "NHS Business Services Authority",
                    "section": "Product identity record",
                    "url": NHS_DMD_SOURCE_URL,
                }
            ],
            "clinical_notice": (
                "This record confirms NHS product identity only. dm+d does not "
                "provide decision support, a verified dose, food rule, warning "
                "set, or HILAL solver constraint."
            ),
        }

    product = SFDA_CACHE.get(medicine_id)
    if not product:
        raise HTTPException(404, "medicine not found")
    return {
        **_sfda_card(product),
        "sfda": product,
        "clinical_information": _clinical_information(medicine_id),
        "warnings": [],
        "administration_guidance": (
            "Follow the prescription and the exact product's approved SPC/PIL."
        ),
        "sources": [
            {
                "title": "SFDA registered drug product",
                "organisation": "Saudi Food and Drug Authority",
                "section": "Product registration record",
                "url": SFDA_PUBLIC_LIST,
            }
        ],
        "clinical_notice": (
            "This record confirms registered product identity only. It does "
            "not contain a verified dose, food rule, warning set, or HILAL "
            "solver constraint."
        ),
    }
