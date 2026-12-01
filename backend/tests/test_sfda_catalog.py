"""SFDA bulk search stays separate from pharmacist-verified solver rules."""

import json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from api.main import app
from core.sfda_catalog import (
    SfdaCache,
    SfdaConfig,
    SfdaImportError,
    access_token,
    build_cache,
    import_from_api,
    normalise_product,
    search_products,
    write_cache,
)

client = TestClient(app)

PRODUCT = {
    "registerNumber": "21-37-10",
    "tradeName": "ORELOX 100MG TABLETS",
    "scientificName": "CEFPODOXIME",
    "strength": "100",
    "strengthUnit": {"nameEn": "mg"},
    "pharmaceuticalForm": {"nameEn": "Tablet"},
    "routeOfAdministration": {"nameEn": "Oral"},
    "atcCode1": "J01DD13",
    "legalStatus": {"nameEn": "Prescription"},
    "company": {"nameEn": "Example manufacturer"},
}


def test_product_identity_is_normalised_without_clinical_rules():
    item = normalise_product(PRODUCT)
    assert item["id"] == "sfda:21-37-10"
    assert item["scientific_name"] == "CEFPODOXIME"
    assert item["form"] == "Tablet"
    assert item["route"] == "Oral"
    assert item["source_status"] == "SFDA_REGISTERED"
    assert "food_guidance" not in item
    assert "doses_per_day" not in item


def test_search_covers_trade_generic_registration_and_arabic_names():
    products = [
        {
            **normalise_product(PRODUCT),
            "trade_name_ar": "اوريلوكس",
        }
    ]
    assert search_products(products, "cefp", limit=10)
    assert search_products(products, "ORE", limit=10)
    assert search_products(products, "21-37", limit=10)
    assert search_products(products, "اور", limit=10)


def test_client_credentials_are_sent_without_exposing_them_in_a_url():
    seen = {}

    def requester(request, timeout):
        seen["url"] = request.full_url
        seen["body"] = parse_qs(request.data.decode("ascii"))
        return {"access_token": "token"}

    config = SfdaConfig(
        drugs_url="https://sfda.example/drugs",
        token_url="https://sfda.example/token",
        consumer_key="key",
        consumer_secret="secret",
    )
    assert access_token(config, requester) == "token"
    assert "secret" not in seen["url"]
    assert seen["body"]["grant_type"] == ["client_credentials"]
    assert seen["body"]["client_secret"] == ["secret"]


def test_paginated_import_collects_every_page_and_deduplicates():
    def requester(request, timeout):
        page = int(parse_qs(urlsplit(request.full_url).query)["page"][0])
        if page == 1:
            return {"data": [PRODUCT], "pageCount": 2}
        return {"data": [PRODUCT, {**PRODUCT, "registerNumber": "second"}],
                "pageCount": 2}

    payload = import_from_api(
        SfdaConfig(
            drugs_url="https://sfda.example/drugs",
            bearer_token="already-issued",
        ),
        requester,
    )
    assert payload["count"] == 2
    assert {item["id"] for item in payload["medicines"]} == {
        "sfda:21-37-10",
        "sfda:second",
    }


def test_missing_api_endpoint_fails_with_actionable_message():
    with pytest.raises(SfdaImportError, match="SFDA_DRUGS_URL"):
        SfdaConfig.from_env({})


def test_cache_reloads_after_an_atomic_import(tmp_path: Path):
    path = tmp_path / "sfda.json"
    cache = SfdaCache(path)
    assert cache.status()["ready"] is False

    payload = build_cache([PRODUCT], imported_from="test")
    write_cache(payload, path)
    assert cache.status()["ready"] is True
    assert cache.status()["count"] == 1
    assert cache.get("sfda:21-37-10")["trade_name"].startswith("ORELOX")


def test_generated_cache_is_valid_utf8_json(tmp_path: Path):
    path = tmp_path / "sfda.json"
    product = {**PRODUCT, "tradeNameAr": "دواء"}
    write_cache(build_cache([product], imported_from="test"), path)
    decoded = json.loads(path.read_text(encoding="utf-8"))
    assert decoded["medicines"][0]["trade_name_ar"] == "دواء"


def test_api_reports_that_the_checked_in_empty_cache_needs_importing():
    response = client.get("/api/medicines/catalogue/status")
    assert response.status_code == 200
    sfda = response.json()["sfda"]
    assert sfda["ready"] is False
    assert sfda["count"] == 0
