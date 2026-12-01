"""HILAL Rx - core/sensitivity.py

Multi-latitude 30-day feasibility sensitivity matrix.

Evaluates a regimen across latitude bands (from Riyadh and Makkah to Cairo,
London, Glasgow, and Tromso) using the deterministic offline prayer-time
engine and CP-SAT solver. Surfaces phase transitions where a regimen shifts
from feasible across the month to mid-month failure or complete infeasibility.
"""

from __future__ import annotations

from datetime import date as Date, timedelta
from typing import Sequence

from .adhan import CITIES, METHODS, Calibration, WindowImplausible, day_window
from .profiles import FoodState, Profile, gate
from .solve import SolveResult, solve
from .window import Window

DEFAULT_SENSITIVITY_CITIES: tuple[str, ...] = (
    "Riyadh",
    "Makkah",
    "Cairo",
    "London",
    "Glasgow",
    "Tromso",
)

# Extra high-latitude reference coordinates for sensitivity sweeps without
# altering CITIES in core/adhan.py.
SENSITIVITY_EXTRA_CITIES: dict[str, tuple[float, float, str, str]] = {
    "Glasgow": (55.8642, -4.2518, "Europe/London", "MWL"),
    "Tromso": (69.6492, 18.9553, "Europe/Oslo", "MWL"),
    "Tromsø": (69.6492, 18.9553, "Europe/Oslo", "MWL"),
    "Edinburgh": (55.9533, -3.1883, "Europe/London", "MWL"),
}

SENSITIVITY_PRESETS: list[dict] = [
    {
        "id": "clean-bid-fit",
        "label": "Clean BID Fit (Metformin + Atorvastatin)",
        "label_ar": "ملاءمة ثنائية يومياً (ميتفورمين + أتورفاستاتين)",
        "description": (
            "Twice-daily meal-linked Metformin paired with once-daily Atorvastatin. "
            "Fits across low and mid-latitudes and reveals high-latitude compression."
        ),
        "start_date": "2026-02-18",
        "days": 30,
        "cities": list(DEFAULT_SENSITIVITY_CITIES),
        "medication_ids": ["metformin_500_bd", "atorvastatin_20_od"],
        "demo_mode": False,
    },
    {
        "id": "levothyroxine-calcium-spacing",
        "label": "Levothyroxine + Calcium 4h Spacing",
        "label_ar": "ليفوثيروكسين + كالسيوم (فاصل ٤ ساعات)",
        "description": (
            "Source-reviewed SmPC 4-hour mineral-absorption separation between "
            "Levothyroxine 100 mcg and Calceos chewable twice daily."
        ),
        "start_date": "2026-02-18",
        "days": 30,
        "cities": list(DEFAULT_SENSITIVITY_CITIES),
        "medication_ids": ["levothyroxine_100_od", "calceos_500_400_bd"],
        "demo_mode": False,
    },
    {
        "id": "q8h-fasting-conflict",
        "label": "Q8H Fasting Conflict (Cefalexin q8h)",
        "label_ar": "تعارض كل ٨ ساعات (سيفاليكسين)",
        "description": (
            "Every-8-hours antibiotic regimen requiring a 16-hour active span, "
            "triggering an arithmetic MUS proof once eating windows narrow."
        ),
        "start_date": "2026-02-18",
        "days": 30,
        "cities": list(DEFAULT_SENSITIVITY_CITIES),
        "medication_ids": ["cefalexin_500_q8h"],
        "demo_mode": False,
    },
    {
        "id": "latitude-phase-transition",
        "label": "Mid-Month Phase Transition (Tight TDS)",
        "label_ar": "انتقال الطور منتصف الشهر (ثلاث مرات يومياً)",
        "description": (
            "Illustrative 3-times-daily regimen that remains feasible early in "
            "Ramadan and crosses the infeasibility boundary as solar days shorten."
        ),
        "start_date": "2026-02-18",
        "days": 30,
        "cities": list(DEFAULT_SENSITIVITY_CITIES),
        "medication_ids": ["demo_tds_tight"],
        "demo_mode": True,
    },
]


def _resolve_city_metadata(city: str) -> tuple[float, float, str, str]:
    if city in CITIES:
        return CITIES[city]
    if city in SENSITIVITY_EXTRA_CITIES:
        return SENSITIVITY_EXTRA_CITIES[city]
    raise KeyError(
        f"unknown sensitivity city {city!r}. Pick one of: "
        + ", ".join(sorted({*CITIES.keys(), *SENSITIVITY_EXTRA_CITIES.keys()}))
    )


def _compute_min_slack_min(
    profiles: list[Profile],
    w: Window,
    result: SolveResult,
) -> int:
    if not result.feasible:
        return 0

    by_id = {p.id: p for p in profiles}
    doses_by_id: dict[str, list[int]] = {}
    for dose in result.schedule:
        doses_by_id.setdefault(dose.profile_id, []).append(dose.t)

    slacks: list[int] = []
    for p in profiles:
        times = doses_by_id.get(p.id, [])
        if not times:
            continue

        if p.is_oral:
            for t in times:
                slacks.append(t)
                slacks.append(w.eating_window_min - t)

        if p.min_interval_min is not None and len(times) >= 2:
            for i in range(len(times) - 1):
                slacks.append((times[i + 1] - times[i]) - p.min_interval_min)

        if p.max_interval_min is not None:
            for i in range(len(times) - 1):
                slacks.append(p.max_interval_min - (times[i + 1] - times[i]))
            slacks.append(
                p.max_interval_min - ((times[0] + w.cycle_min) - times[-1])
            )

        for t in times:
            if p.forced_anchor == "iftar":
                slacks.append(t - w.iftar_meal_start)
                slacks.append(w.iftar_meal_end - t)
            elif p.forced_anchor == "suhoor":
                slacks.append(t - w.suhoor_meal_start)
                slacks.append(w.suhoor_meal_end - t)
            elif p.food_state is FoodState.WITH_FOOD:
                if t <= w.iftar_meal_end:
                    slacks.append(min(t - w.iftar_meal_start, w.iftar_meal_end - t))
                else:
                    slacks.append(min(t - w.suhoor_meal_start, w.suhoor_meal_end - t))
            elif p.food_state is FoodState.EMPTY_STOMACH:
                slacks.append(t - (w.iftar_meal_end + p.min_gap_after_food_min))
                slacks.append((w.suhoor_meal_start - p.min_gap_before_food_min) - t)

    by_tag: dict[str, list[Profile]] = {}
    for p in profiles:
        for tag in p.tags:
            by_tag.setdefault(tag, []).append(p)

    for a in profiles:
        times_a = doses_by_id.get(a.id, [])
        for sc in a.spacing_conflicts:
            sep = int(sc.min_separation_h * 60)
            for b in by_tag.get(sc.with_tag, []):
                if b.id == a.id or b.id not in by_id:
                    continue
                for ta in times_a:
                    for tb in doses_by_id.get(b.id, []):
                        slacks.append(abs(ta - tb) - sep)

    return max(0, min(slacks)) if slacks else w.eating_window_min


def _classify_phase(
    feasible_days: int,
    total_days: int,
    has_tight: bool,
) -> str:
    if feasible_days == 0:
        return "INFEASIBLE"
    if feasible_days < total_days:
        return "PHASE_TRANSITION"
    if has_tight:
        return "TIGHT_FIT"
    return "ALL_FEASIBLE"


def compute_latitude_feasibility_matrix(
    profiles: list[Profile],
    *,
    start_date: str | Date = "2026-02-18",
    days: int = 30,
    cities: Sequence[str] = DEFAULT_SENSITIVITY_CITIES,
    demo_mode: bool = False,
    method_override: str | None = None,
) -> dict:
    """Evaluate a verified regimen across latitudes and days of the fast."""
    if not profiles:
        raise ValueError("add at least one medicine timing rule")
    if days < 1 or days > 40:
        raise ValueError("days must be between 1 and 40")
    if not cities:
        raise ValueError("at least one city is required")
    if method_override is not None and method_override not in METHODS:
        raise KeyError(f"unknown method {method_override!r}")

    gate(profiles, demo_mode=demo_mode)

    start = (
        Date.fromisoformat(start_date)
        if isinstance(start_date, str)
        else start_date
    )

    city_results: list[dict] = []
    phase_counts = {
        "all_feasible": 0,
        "tight_fit": 0,
        "phase_transition": 0,
        "infeasible": 0,
    }

    for city in cities:
        lat, lon, tz, default_method = _resolve_city_metadata(city)
        method = method_override or default_method
        cal = Calibration(
            city=city,
            method=method,
            lat=lat,
            lon=lon,
            tz=tz,
        )

        day_rows: list[dict] = []
        valid_windows: list[int] = []
        feasible_slacks: list[int] = []
        first_failure_day: int | None = None
        high_latitude_days = 0
        has_tight = False

        for offset in range(days):
            d = start + timedelta(days=offset)
            day_index = offset + 1
            try:
                dw = day_window(cal, d)
            except (WindowImplausible, ValueError, RuntimeError):
                if first_failure_day is None:
                    first_failure_day = day_index
                day_rows.append(
                    {
                        "day_index": day_index,
                        "date": d.isoformat(),
                        "fajr": None,
                        "maghrib": None,
                        "eating_window_min": 0,
                        "fast_duration_min": 1440,
                        "feasible": False,
                        "solver_status": "INFEASIBLE",
                        "fit_status": "IMPOSSIBLE",
                        "min_slack_min": 0,
                        "high_latitude_uncertainty": True,
                        "skipped": True,
                    }
                )
                high_latitude_days += 1
                continue

            if dw.high_latitude_uncertainty:
                high_latitude_days += 1

            result = solve(profiles, dw.window, demo_mode=demo_mode)
            slack = _compute_min_slack_min(profiles, dw.window, result)
            valid_windows.append(dw.window.eating_window_min)
            if result.feasible:
                feasible_slacks.append(slack)
                if result.fit_status == "TIGHT":
                    has_tight = True
            elif first_failure_day is None:
                first_failure_day = day_index

            day_rows.append(
                {
                    "day_index": day_index,
                    "date": d.isoformat(),
                    "fajr": dw.fajr,
                    "maghrib": dw.maghrib,
                    "eating_window_min": dw.window.eating_window_min,
                    "fast_duration_min": dw.window.fast_duration_min,
                    "feasible": result.feasible,
                    "solver_status": "OPTIMAL" if result.feasible else "INFEASIBLE",
                    "fit_status": result.fit_status,
                    "min_slack_min": slack,
                    "high_latitude_uncertainty": dw.high_latitude_uncertainty,
                    "skipped": False,
                }
            )

        feasible_days = sum(1 for row in day_rows if row["feasible"])
        phase_label = _classify_phase(feasible_days, days, has_tight)
        phase_counts[phase_label.lower()] += 1

        city_results.append(
            {
                "city": city,
                "lat": lat,
                "lon": lon,
                "tz": tz,
                "method": method,
                "days_evaluated": days,
                "feasible_days": feasible_days,
                "first_failure_day": first_failure_day,
                "min_eating_window_min": min(valid_windows) if valid_windows else 0,
                "max_eating_window_min": max(valid_windows) if valid_windows else 0,
                "min_slack_min": min(feasible_slacks) if feasible_slacks else 0,
                "high_latitude_days": high_latitude_days,
                "phase_label": phase_label,
                "days": day_rows,
            }
        )

    return {
        "start_date": start.isoformat(),
        "days": days,
        "regimen": [
            {
                "profile_id": p.id,
                "name_en": p.name_en,
                "name_ar": p.name_ar,
                "doses_per_day": p.doses_per_day,
            }
            for p in profiles
        ],
        "phase_summary": phase_counts,
        "cities": city_results,
    }
