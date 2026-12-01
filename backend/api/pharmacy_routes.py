"""Consent-triggered nearby pharmacy discovery using OpenStreetMap data."""

from __future__ import annotations

import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from threading import Lock

from fastapi import APIRouter, HTTPException, Query


router = APIRouter()

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
_CACHE_TTL_SECONDS = 300
_CACHE: dict[tuple[float, float, int, int], tuple[float, dict]] = {}
_CACHE_LOCK = Lock()


def _distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    radius_m = 6_371_000
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(radius_m * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)))


def _address(tags: dict) -> str | None:
    direct = tags.get("addr:full")
    if direct:
        return str(direct)
    street = " ".join(
        part for part in (tags.get("addr:housenumber"), tags.get("addr:street")) if part
    )
    locality = tags.get("addr:city") or tags.get("addr:town") or tags.get("addr:suburb")
    postcode = tags.get("addr:postcode")
    value = ", ".join(str(part) for part in (street, locality, postcode) if part)
    return value or None


def _parse(payload: dict, origin_lat: float, origin_lon: float, limit: int) -> list[dict]:
    pharmacies: list[dict] = []
    seen: set[tuple[str, int]] = set()
    for element in payload.get("elements", []):
        kind = str(element.get("type", ""))
        identifier = element.get("id")
        if not isinstance(identifier, int) or (kind, identifier) in seen:
            continue
        tags = element.get("tags") or {}
        if tags.get("amenity") != "pharmacy" and tags.get("healthcare") != "pharmacy":
            continue
        lat = element.get("lat")
        lon = element.get("lon")
        if lat is None or lon is None:
            center = element.get("center") or {}
            lat, lon = center.get("lat"), center.get("lon")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            continue
        seen.add((kind, identifier))
        distance = _distance_m(origin_lat, origin_lon, float(lat), float(lon))
        pharmacies.append(
            {
                "id": f"osm-{kind}-{identifier}",
                "name": tags.get("name") or tags.get("brand") or "Community pharmacy",
                "address": _address(tags),
                "opening_hours": tags.get("opening_hours"),
                "phone": tags.get("contact:phone") or tags.get("phone"),
                "email": tags.get("contact:email") or tags.get("email"),
                "website": tags.get("contact:website") or tags.get("website"),
                "wheelchair": tags.get("wheelchair"),
                "distance_m": distance,
                "lat": float(lat),
                "lon": float(lon),
                "map_url": (
                    "https://www.openstreetmap.org/"
                    f"?mlat={float(lat):.6f}&mlon={float(lon):.6f}"
                    f"#map=18/{float(lat):.6f}/{float(lon):.6f}"
                ),
            }
        )
    pharmacies.sort(key=lambda pharmacy: (pharmacy["distance_m"], pharmacy["name"]))
    return pharmacies[:limit]


def _query_overpass(lat: float, lon: float, radius_m: int) -> dict:
    query = f"""
[out:json][timeout:15];
(
  nwr(around:{radius_m},{lat},{lon})["amenity"="pharmacy"];
  nwr(around:{radius_m},{lat},{lon})["healthcare"="pharmacy"];
);
out center tags;
"""
    request = urllib.request.Request(
        OVERPASS_URL,
        data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
        headers={
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "HILAL-Rx-Hackathon/1.0 (non-commercial pharmacy finder)",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise HTTPException(
            502,
            "Nearby pharmacy data is temporarily unavailable. Try again shortly.",
        ) from exc


@router.get("/api/pharmacies/nearby")
def nearby_pharmacies(
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
    radius_m: int = Query(default=5000, ge=500, le=10000),
    limit: int = Query(default=8, ge=1, le=20),
):
    """Return approximate straight-line distance to live mapped pharmacies."""
    cache_key = (round(lat, 3), round(lon, 3), radius_m, limit)
    now = time.monotonic()
    with _CACHE_LOCK:
        cached = _CACHE.get(cache_key)
        if cached and now - cached[0] < _CACHE_TTL_SECONDS:
            return {**cached[1], "cached": True}

    payload = _query_overpass(lat, lon, radius_m)
    result = {
        "results": _parse(payload, lat, lon, limit),
        "origin": {"lat": lat, "lon": lon},
        "radius_m": radius_m,
        "distance_type": "straight_line_approximation",
        "source": "OpenStreetMap contributors",
        "source_url": "https://www.openstreetmap.org/copyright",
        "notice": (
            "Listings and opening hours may be incomplete. Call the pharmacy before travelling. "
            "Your location is not added to your account or persistent database. "
            "A rounded search area may remain in memory for up to five minutes to reduce "
            "duplicate map requests."
        ),
        "cached": False,
    }
    with _CACHE_LOCK:
        _CACHE[cache_key] = (now, result)
    return result
