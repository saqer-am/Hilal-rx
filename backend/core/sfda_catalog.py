"""SFDA registered-drug importer and local search cache.

The SFDA catalogue proves product identity and registration. It does not
provide HILAL solver constraints, so every imported product remains
PHARMACIST_VERIFY until a separate profile is reviewed and signed.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Mapping
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

SFDA_CACHE_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "sfda_medicines.json"
)
SFDA_API_DOCUMENTATION = (
    "https://developer.sfda.gov.sa/apidoc/registered-drug-service/84"
)
SFDA_PUBLIC_LIST = "https://www.sfda.gov.sa/en/drugs-list"


class SfdaImportError(RuntimeError):
    """Raised when configuration, authentication or API data is invalid."""


def _normalise(value: str) -> str:
    cleaned = "".join(char if char.isalnum() else " " for char in value.casefold())
    return " ".join(cleaned.split())


def _string(value) -> str:
    if value is None:
        return ""
    if isinstance(value, dict):
        for key in (
            "nameEn",
            "englishName",
            "name",
            "descriptionEn",
            "nameAr",
            "arabicName",
        ):
            if value.get(key) not in (None, ""):
                return str(value[key]).strip()
        return ""
    return str(value).strip()


def _first(record: dict, *keys: str) -> str:
    for key in keys:
        value = _string(record.get(key))
        if value:
            return value
    return ""


def normalise_product(record: dict) -> dict:
    """Map common SFDA response field variants into HILAL's cache schema."""
    register_number = _first(
        record, "registerNumber", "registrationNumber", "regNo", "regNumber"
    )
    trade_name = _first(record, "tradeName", "brandName", "productName")
    scientific_name = _first(
        record, "scientificName", "genericName", "activeIngredient"
    )
    strength = _first(record, "strength", "productStrength")
    strength_unit = _first(record, "strengthUnit", "unit")
    form = _first(
        record, "pharmaceuticalForm", "dosageForm", "doseForm", "form"
    )
    route = _first(
        record, "routeOfAdministration", "administrationRoute", "route"
    )
    manufacturer = _first(
        record, "manufacturer", "company", "marketingCompany", "agent"
    )

    identity = "|".join(
        (register_number, trade_name, scientific_name, strength, form)
    )
    if not any((register_number, trade_name, scientific_name)):
        raise SfdaImportError("SFDA product has no registration number or name")
    stable_id = register_number or hashlib.sha256(
        identity.encode("utf-8")
    ).hexdigest()[:16]

    return {
        "id": f"sfda:{stable_id}",
        "register_number": register_number,
        "trade_name": trade_name,
        "trade_name_ar": _first(record, "tradeNameAr", "arabicTradeName"),
        "scientific_name": scientific_name,
        "scientific_name_ar": _first(
            record, "scientificNameAr", "arabicScientificName"
        ),
        "strength": strength,
        "strength_unit": strength_unit,
        "form": form,
        "route": route,
        "atc_code": _first(record, "atcCode1", "atcCode", "atc"),
        "legal_status": _first(record, "legalStatus", "prescriptionStatus"),
        "marketing_status": _first(
            record, "marketingStatus", "authorizationStatus"
        ),
        "manufacturer": manufacturer,
        "barcode": _first(record, "barcode", "gtin", "GTIN"),
        "source_status": "SFDA_REGISTERED",
    }


def extract_records(payload) -> list[dict]:
    """Extract product rows from documented and commonly wrapped JSON shapes."""
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if not isinstance(payload, dict):
        raise SfdaImportError("SFDA response must be a JSON object or list")

    for key in ("data", "items", "results", "drugs", "medicines"):
        value = payload.get(key)
        if isinstance(value, list):
            return [row for row in value if isinstance(row, dict)]
        if isinstance(value, dict):
            nested = extract_records(value)
            if nested:
                return nested
    return []


def _page_count(payload) -> int | None:
    if not isinstance(payload, dict):
        return None
    for key in ("pageCount", "page_count", "totalPages", "total_pages"):
        try:
            if payload.get(key) is not None:
                return int(payload[key])
        except (TypeError, ValueError):
            pass
    for key in ("meta", "pagination", "data"):
        if isinstance(payload.get(key), dict):
            found = _page_count(payload[key])
            if found is not None:
                return found
    return None


def _with_query(url: str, **updates) -> str:
    split = urlsplit(url)
    query = dict(parse_qsl(split.query, keep_blank_values=True))
    query.update({key: str(value) for key, value in updates.items()})
    return urlunsplit(
        (split.scheme, split.netloc, split.path, urlencode(query), split.fragment)
    )


@dataclass(frozen=True)
class SfdaConfig:
    drugs_url: str
    token_url: str = ""
    consumer_key: str = ""
    consumer_secret: str = ""
    bearer_token: str = ""
    auth_style: str = "body"
    page_parameter: str = "page"
    page_size_parameter: str = ""
    page_size: int = 100
    max_pages: int = 2000
    timeout_seconds: float = 30.0

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "SfdaConfig":
        values = env if env is not None else os.environ
        drugs_url = values.get("SFDA_DRUGS_URL", "").strip()
        if not drugs_url:
            raise SfdaImportError(
                "SFDA_DRUGS_URL is required. Copy the subscribed list endpoint "
                "from the SFDA developer portal into deployment secrets."
            )
        return cls(
            drugs_url=drugs_url,
            token_url=values.get("SFDA_TOKEN_URL", "").strip(),
            consumer_key=values.get("SFDA_CONSUMER_KEY", "").strip(),
            consumer_secret=values.get("SFDA_CONSUMER_SECRET", "").strip(),
            bearer_token=values.get("SFDA_BEARER_TOKEN", "").strip(),
            auth_style=values.get("SFDA_AUTH_STYLE", "body").strip().lower(),
            page_parameter=values.get("SFDA_PAGE_PARAMETER", "page").strip(),
            page_size_parameter=values.get(
                "SFDA_PAGE_SIZE_PARAMETER", ""
            ).strip(),
            page_size=int(values.get("SFDA_PAGE_SIZE", "100")),
            max_pages=int(values.get("SFDA_MAX_PAGES", "2000")),
            timeout_seconds=float(values.get("SFDA_TIMEOUT_SECONDS", "30")),
        )


JsonRequester = Callable[[Request, float], object]


def request_json(request: Request, timeout: float) -> object:
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8-sig"))
    except Exception as exc:
        raise SfdaImportError(f"SFDA request failed: {exc}") from exc


def access_token(
    config: SfdaConfig, requester: JsonRequester = request_json
) -> str:
    if config.bearer_token:
        return config.bearer_token
    if not config.token_url:
        raise SfdaImportError(
            "SFDA_TOKEN_URL is required when SFDA_BEARER_TOKEN is not set"
        )
    if not config.consumer_key or not config.consumer_secret:
        raise SfdaImportError(
            "SFDA_CONSUMER_KEY and SFDA_CONSUMER_SECRET are required"
        )
    if config.auth_style not in {"body", "basic"}:
        raise SfdaImportError("SFDA_AUTH_STYLE must be 'body' or 'basic'")

    form = {"grant_type": "client_credentials"}
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    if config.auth_style == "body":
        form.update(
            {
                "client_id": config.consumer_key,
                "client_secret": config.consumer_secret,
            }
        )
    else:
        raw = f"{config.consumer_key}:{config.consumer_secret}".encode("utf-8")
        headers["Authorization"] = "Basic " + base64.b64encode(raw).decode()

    payload = requester(
        Request(
            config.token_url,
            data=urlencode(form).encode("ascii"),
            headers=headers,
            method="POST",
        ),
        config.timeout_seconds,
    )
    if not isinstance(payload, dict):
        raise SfdaImportError("SFDA token response is not a JSON object")
    token = payload.get("access_token") or payload.get("accessToken")
    if not token and isinstance(payload.get("data"), dict):
        token = payload["data"].get("access_token") or payload["data"].get(
            "accessToken"
        )
    if not token:
        raise SfdaImportError("SFDA token response did not contain an access token")
    return str(token)


def build_cache(products: list[dict], *, imported_from: str) -> dict:
    normalised: dict[str, dict] = {}
    rejected = 0
    for product in products:
        try:
            item = normalise_product(product)
        except SfdaImportError:
            rejected += 1
            continue
        normalised[item["id"]] = item
    medicines = sorted(
        normalised.values(),
        key=lambda item: (
            item["scientific_name"].casefold(),
            item["trade_name"].casefold(),
            item["id"],
        ),
    )
    return {
        "source": "Saudi Food and Drug Authority Registered Drug Service",
        "source_status": "SFDA_REGISTERED",
        "api_documentation": SFDA_API_DOCUMENTATION,
        "imported_from": imported_from,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "count": len(medicines),
        "rejected_count": rejected,
        "medicines": medicines,
    }


def import_from_api(
    config: SfdaConfig, requester: JsonRequester = request_json
) -> dict:
    token = access_token(config, requester)
    rows: list[dict] = []

    for page in range(1, config.max_pages + 1):
        updates = {config.page_parameter: page}
        if config.page_size_parameter:
            updates[config.page_size_parameter] = config.page_size
        url = _with_query(config.drugs_url, **updates)
        payload = requester(
            Request(
                url,
                headers={
                    "Accept": "application/json",
                    "Authorization": f"Bearer {token}",
                },
                method="GET",
            ),
            config.timeout_seconds,
        )
        page_rows = extract_records(payload)
        rows.extend(page_rows)

        page_count = _page_count(payload)
        if not page_rows or (page_count is not None and page >= page_count):
            break
    else:
        raise SfdaImportError(
            f"SFDA import reached SFDA_MAX_PAGES={config.max_pages}; increase "
            "the limit only after checking the subscribed API pagination."
        )

    if not rows:
        raise SfdaImportError("SFDA API returned no registered drug products")
    return build_cache(rows, imported_from="sfda_api")


def write_cache(payload: dict, path: Path = SFDA_CACHE_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def search_products(products: list[dict], query: str, *, limit: int) -> list[dict]:
    needle = _normalise(query)
    if not needle:
        return []
    ranked: list[tuple[int, str, dict]] = []
    for product in products:
        names = [
            product.get("scientific_name", ""),
            product.get("trade_name", ""),
            product.get("scientific_name_ar", ""),
            product.get("trade_name_ar", ""),
            product.get("register_number", ""),
            product.get("barcode", ""),
        ]
        normalised = [_normalise(name) for name in names if name]
        haystack = " ".join(normalised)
        if any(name.startswith(needle) for name in normalised):
            rank = 0
        elif all(token in haystack for token in needle.split()):
            rank = 1
        else:
            continue
        ranked.append((rank, product.get("scientific_name", "").casefold(), product))
    ranked.sort(key=lambda item: (item[0], item[1], item[2]["id"]))
    return [item[2] for item in ranked[:limit]]


class SfdaCache:
    """Reload the generated cache only when its modification time changes."""

    def __init__(self, path: Path = SFDA_CACHE_PATH):
        self.path = path
        self._lock = threading.Lock()
        self._mtime_ns: int | None = None
        self._payload: dict | None = None

    def _read(self) -> dict:
        with self._lock:
            mtime = self.path.stat().st_mtime_ns if self.path.exists() else -1
            if self._payload is not None and mtime == self._mtime_ns:
                return self._payload
            if self.path.exists():
                payload = json.loads(self.path.read_text(encoding="utf-8"))
            else:
                payload = {"count": 0, "fetched_at": None, "medicines": []}
            if not isinstance(payload.get("medicines"), list):
                raise SfdaImportError("SFDA cache has no medicines list")
            self._payload = payload
            self._mtime_ns = mtime
            return payload

    def status(self) -> dict:
        payload = self._read()
        count = len(payload["medicines"])
        return {
            "ready": count > 0,
            "count": count,
            "fetched_at": payload.get("fetched_at"),
            "source": payload.get(
                "source", "Saudi Food and Drug Authority Registered Drug Service"
            ),
            "api_documentation": SFDA_API_DOCUMENTATION,
        }

    def search(self, query: str, *, limit: int) -> list[dict]:
        return search_products(self._read()["medicines"], query, limit=limit)

    def get(self, medicine_id: str) -> dict | None:
        return next(
            (
                item
                for item in self._read()["medicines"]
                if item.get("id") == medicine_id
            ),
            None,
        )
