"""NHS dm+d remains searchable identity data, never a solver bypass."""

from __future__ import annotations

import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import api.medicine_routes as medicine_routes
from api.main import app
from core.nhs_catalog import (
    NhsDmdCache,
    NhsDmdError,
    TrudConfig,
    import_archive,
    iter_archive_records,
)


VTM_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<VIRTUAL_THERAPEUTIC_MOIETIES>
  <VTM><VTMID>1001</VTMID><NM>Testmed</NM></VTM>
</VIRTUAL_THERAPEUTIC_MOIETIES>
"""

VMP_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<VIRTUAL_MEDICINAL_PRODUCTS>
  <VMP>
    <VPID>2002</VPID><NM>Testmed 500mg tablets</NM><VTMID>1001</VTMID>
  </VMP>
  <VMP>
    <VPID>2003</VPID><NM>Another medicine oral solution</NM><VTMID>1002</VTMID>
  </VMP>
</VIRTUAL_MEDICINAL_PRODUCTS>
"""


def _archive(path: Path) -> Path:
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("release/f_vtm2_130726.xml", VTM_XML)
        archive.writestr("release/f_vmp2_130726.xml", VMP_XML)
        archive.writestr("release/readme.txt", "official fixture shape")
    return path


def test_streams_selected_concept_classes(tmp_path: Path):
    records = list(
        iter_archive_records(_archive(tmp_path / "dmd.zip"), classes=["VMP"])
    )
    assert [record["dmd_id"] for record in records] == ["2002", "2003"]
    assert records[0]["vtm_id"] == "1001"
    assert records[0]["concept_class"] == "VMP"


def test_import_builds_searchable_sqlite_database(tmp_path: Path):
    database = tmp_path / "nhs.sqlite3"
    result = import_archive(
        _archive(tmp_path / "dmd.zip"),
        database,
        metadata={"release_name": "Release test", "release_date": "2026-07-13"},
    )
    cache = NhsDmdCache(database)

    assert result["count"] == 3
    assert result["class_counts"]["VMP"] == 2
    assert cache.status()["ready"] is True
    assert cache.status()["release"] == "Release test"
    assert cache.search("testmed 500", limit=10)[0]["dmd_id"] == "2002"
    assert cache.search("2002", limit=10)[0]["name"] == "Testmed 500mg tablets"
    assert cache.get("nhs-dmd:2002")["name"] == "Testmed 500mg tablets"


def test_missing_archive_classes_is_actionable(tmp_path: Path):
    path = tmp_path / "empty.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("readme.txt", "no XML")
    with pytest.raises(NhsDmdError, match="expected VTM/VMP"):
        list(iter_archive_records(path))


def test_missing_trud_key_is_actionable():
    with pytest.raises(NhsDmdError, match="TRUD_API_KEY"):
        TrudConfig.from_env({})


def test_unbuilt_cache_is_safe(tmp_path: Path):
    cache = NhsDmdCache(tmp_path / "missing.sqlite3")
    assert cache.status()["ready"] is False
    assert cache.search("metformin", limit=10) == []
    assert cache.get("nhs-dmd:1") is None


def test_nhs_api_results_are_identity_only(tmp_path: Path, monkeypatch):
    database = tmp_path / "nhs.sqlite3"
    import_archive(_archive(tmp_path / "dmd.zip"), database)
    monkeypatch.setattr(medicine_routes, "NHS_CACHE", NhsDmdCache(database))
    client = TestClient(app)

    response = client.get(
        "/api/medicines/search",
        params={"q": "testmed 500", "catalogue": "nhs"},
    )
    assert response.status_code == 200
    card = response.json()["results"][0]
    assert card["id"] == "nhs-dmd:2002"
    assert card["catalogue_source"] == "NHS_DMD"
    assert card["verification_status"] == "PHARMACIST_VERIFY"
    assert card["solver_eligible"] is False

    detail = client.get("/api/medicines/nhs-dmd:2002").json()
    assert detail["dmd_id"] == "2002"
    assert detail["warnings"] == []
    assert "does not provide decision support" in detail["clinical_notice"]
    clinical = client.get("/api/medicines/nhs-dmd:2002/clinical").json()
    assert clinical["document_match_status"] == "SOURCE_MATCH_REQUIRED"
    assert clinical["exact_product_selected"] is False
    assert clinical["available_sections"] == 0
    assert all(section["items"] == [] for section in clinical["sections"])


def test_catalogue_status_reports_nhs_cache(tmp_path: Path, monkeypatch):
    database = tmp_path / "nhs.sqlite3"
    import_archive(_archive(tmp_path / "dmd.zip"), database)
    monkeypatch.setattr(medicine_routes, "NHS_CACHE", NhsDmdCache(database))

    payload = TestClient(app).get("/api/medicines/catalogue/status").json()
    assert payload["nhs"]["ready"] is True
    assert payload["nhs"]["count"] == 3
    assert "does not bypass" in payload["solver_rule"]
