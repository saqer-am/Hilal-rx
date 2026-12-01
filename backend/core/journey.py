"""Time-zone aware medication interval auditing for a confirmed itinerary."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from .adhan import CITIES
from .profiles import Profile, gate
from .solve import STANDING_ADVISORY


@dataclass(frozen=True)
class JourneyItinerary:
    origin_city: str
    destination_city: str
    departure_local: str
    arrival_local: str
    confirmed: bool = False


@dataclass(frozen=True)
class JourneyDosePair:
    profile_id: str
    last_dose_local: str
    next_dose_local: str


def _cities_in_text(text: str) -> list[str]:
    found = []
    folded = text.casefold()
    for city in CITIES:
        index = folded.find(city.casefold())
        if index >= 0:
            found.append((index, city))
    return [city for _, city in sorted(found)]


def parse_itinerary(text: str, profiles: list[Profile]) -> dict:
    source = text.strip()
    if not source:
        raise ValueError("itinerary description is required")
    if len(source) > 3000:
        raise ValueError("itinerary description exceeds the 3000 character limit")
    cities = _cities_in_text(source)
    datetimes = re.findall(r"\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}\b", source)
    profile = next(
        (
            item
            for item in profiles
            if item.id.split("_")[0].casefold() in source.casefold()
            or item.name_en.split()[0].casefold() in source.casefold()
        ),
        profiles[0] if len(profiles) == 1 else None,
    )
    questions = []
    if len(cities) < 2:
        questions.append("Provide both the departure and arrival city.")
    if len(datetimes) < 4:
        questions.append(
            "Provide local departure, arrival, last-dose, and next-dose date-times in YYYY-MM-DD HH:MM format."
        )
    if profile is None:
        questions.append("Which medicine interval should HILAL audit?")

    itinerary = None
    dose_pairs = []
    if len(cities) >= 2 and len(datetimes) >= 2:
        itinerary = asdict(
            JourneyItinerary(cities[0], cities[1], datetimes[0], datetimes[1])
        )
    if profile and len(datetimes) >= 4:
        dose_pairs.append(
            asdict(JourneyDosePair(profile.id, datetimes[2], datetimes[3]))
        )
    return {
        "status": "NEEDS_CLARIFICATION" if questions else "AWAITING_CONFIRMATION",
        "itinerary": itinerary,
        "dose_pairs": dose_pairs,
        "questions": questions,
        "notice": (
            "HILAL has structured local clock readings only. The itinerary must be "
            "confirmed before they are converted to UTC. HILAL does not decide whether a traveller should fast."
        ),
    }


def _local(value: str, city: str) -> datetime:
    if city not in CITIES:
        raise KeyError(f"unknown city: {city}")
    try:
        naive = datetime.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"invalid local date-time: {value}") from exc
    return naive.replace(tzinfo=ZoneInfo(CITIES[city][2]))


def audit_journey(
    profiles: list[Profile],
    itinerary: JourneyItinerary,
    dose_pairs: list[JourneyDosePair],
    *,
    demo_mode: bool = False,
) -> dict:
    if not itinerary.confirmed:
        raise ValueError("the itinerary must be explicitly confirmed")
    gate(profiles, demo_mode=demo_mode)
    by_id = {profile.id: profile for profile in profiles}
    departure = _local(itinerary.departure_local, itinerary.origin_city)
    arrival = _local(itinerary.arrival_local, itinerary.destination_city)
    elapsed = int((arrival - departure).total_seconds() // 60)
    if not 0 < elapsed <= 48 * 60:
        raise ValueError("journey duration must be greater than zero and no more than 48 hours")

    checks = []
    overall = "CLEAR"
    for pair in dose_pairs:
        if pair.profile_id not in by_id:
            raise ValueError(f"unknown journey medicine: {pair.profile_id}")
        profile = by_id[pair.profile_id]
        last = _local(pair.last_dose_local, itinerary.origin_city)
        nxt = _local(pair.next_dose_local, itinerary.destination_city)
        if last > departure:
            raise ValueError(f"{profile.name_en}: last dose is after departure")
        if nxt < arrival:
            raise ValueError(f"{profile.name_en}: next dose is before arrival")
        actual_gap = int((nxt - last).total_seconds() // 60)
        wall_gap = int(
            (
                datetime.fromisoformat(pair.next_dose_local)
                - datetime.fromisoformat(pair.last_dose_local)
            ).total_seconds()
            // 60
        )
        if profile.min_interval_min is not None and actual_gap < profile.min_interval_min:
            status = "TOO_SOON"
        elif profile.max_interval_min is not None and actual_gap > profile.max_interval_min:
            status = "TOO_LATE"
        elif profile.min_interval_min is None and profile.max_interval_min is None:
            status = "NO_REVIEWED_INTERVAL"
        else:
            status = "VALID_INTERVAL"
        if status in {"TOO_SOON", "TOO_LATE"}:
            overall = "REVIEW_REQUIRED"
        elif status == "NO_REVIEWED_INTERVAL" and overall == "CLEAR":
            overall = "INFORMATION_ONLY"
        checks.append(
            {
                "profile_id": profile.id,
                "medicine": profile.name_en,
                "status": status,
                "last_dose_local": pair.last_dose_local,
                "next_dose_local": pair.next_dose_local,
                "last_dose_utc": last.astimezone(ZoneInfo("UTC")).isoformat(),
                "next_dose_utc": nxt.astimezone(ZoneInfo("UTC")).isoformat(),
                "actual_elapsed_min": actual_gap,
                "wall_clock_difference_min": wall_gap,
                "clock_error_min": wall_gap - actual_gap,
                "min_interval_min": profile.min_interval_min,
                "max_interval_min": profile.max_interval_min,
            }
        )
    return {
        "status": overall,
        "itinerary": asdict(itinerary),
        "departure_utc": departure.astimezone(ZoneInfo("UTC")).isoformat(),
        "arrival_utc": arrival.astimezone(ZoneInfo("UTC")).isoformat(),
        "journey_elapsed_min": elapsed,
        "timezone_shift_min": int((arrival.utcoffset() - departure.utcoffset()).total_seconds() // 60),
        "checks": checks,
        "referral_recommended": overall == "REVIEW_REQUIRED",
        "advisory": STANDING_ADVISORY,
        "notice": (
            "The audit compares confirmed local clock entries on one UTC timeline. "
            "It does not issue a religious ruling or propose a dose."
        ),
    }
