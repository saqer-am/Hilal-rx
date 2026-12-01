"""Source-backed medicine catalogue used by the search API.

This module is deliberately separate from ``core.profiles``. Catalogue
content is for lookup and pharmacist review; it never becomes a solver rule
without an explicit, independently verified constraint profile.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

CATALOG_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "medicines.json"
)

_REQUIRED_FIELDS = {
    "id",
    "generic_name",
    "display_name",
    "route",
    "form",
    "strengths",
    "food_guidance",
    "administration_guidance",
    "warnings",
    "clinical_sections",
    "source_reviewed_at",
    "sources",
}

_REQUIRED_CLINICAL_SECTIONS = {
    "uses",
    "contraindications",
    "interactions",
    "pregnancy_breastfeeding",
    "side_effects",
}


class CatalogueError(ValueError):
    """Raised when source catalogue data is malformed."""


def _normalise(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()


def load_medicines(path: Path | None = None) -> dict[str, dict]:
    source = path or CATALOG_PATH
    raw = json.loads(source.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise CatalogueError("medicine catalogue must be a JSON list")

    medicines: dict[str, dict] = {}
    for index, medicine in enumerate(raw):
        if not isinstance(medicine, dict):
            raise CatalogueError(f"catalogue row {index} must be an object")

        missing = sorted(_REQUIRED_FIELDS - medicine.keys())
        if missing:
            raise CatalogueError(
                f"catalogue row {index} is missing fields: {missing}"
            )

        medicine_id = medicine["id"]
        if medicine_id in medicines:
            raise CatalogueError(f"duplicate medicine id: {medicine_id}")
        if not medicine["sources"]:
            raise CatalogueError(f"{medicine_id} has no source")

        clinical_sections = medicine["clinical_sections"]
        if not isinstance(clinical_sections, dict):
            raise CatalogueError(
                f"{medicine_id} clinical_sections must be an object"
            )
        missing_sections = sorted(
            _REQUIRED_CLINICAL_SECTIONS - clinical_sections.keys()
        )
        if missing_sections:
            raise CatalogueError(
                f"{medicine_id} is missing clinical sections: {missing_sections}"
            )
        for section_id in _REQUIRED_CLINICAL_SECTIONS:
            items = clinical_sections[section_id]
            if not isinstance(items, list) or not items or not all(
                isinstance(item, str) and item.strip() for item in items
            ):
                raise CatalogueError(
                    f"{medicine_id}.{section_id} must contain reviewed text"
                )

        has_exact_smpc = False
        for source_record in medicine["sources"]:
            if not source_record.get("url", "").startswith("https://"):
                raise CatalogueError(
                    f"{medicine_id} has a non-HTTPS or missing source URL"
                )
            if (
                source_record.get("document_type") == "SmPC"
                and source_record.get("url", "").startswith(
                    "https://www.medicines.org.uk/emc/product/"
                )
            ):
                has_exact_smpc = True
        if not has_exact_smpc:
            raise CatalogueError(
                f"{medicine_id} has no exact-product emc SmPC"
            )

        medicines[medicine_id] = medicine
    return medicines


def search_medicines(
    medicines: dict[str, dict], query: str, *, limit: int = 10
) -> list[dict]:
    """Return deterministic autocomplete matches, best prefix matches first."""
    needle = _normalise(query)
    if not needle:
        return []

    ranked: list[tuple[int, str, dict]] = []
    for medicine in medicines.values():
        names = [
            medicine["generic_name"],
            medicine["display_name"],
            medicine["id"],
            *medicine.get("brand_names", []),
            *medicine.get("aliases", []),
        ]
        normalised_names = [_normalise(name) for name in names]
        haystack = " ".join(normalised_names)

        if any(name.startswith(needle) for name in normalised_names):
            rank = 0
        elif all(token in haystack for token in needle.split()):
            rank = 1
        else:
            continue

        ranked.append((rank, medicine["generic_name"].casefold(), medicine))

    ranked.sort(key=lambda item: (item[0], item[1], item[2]["id"]))
    return [item[2] for item in ranked[:limit]]
