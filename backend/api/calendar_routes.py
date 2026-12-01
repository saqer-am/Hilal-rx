"""
HILAL Rx - api/calendar_routes.py

Endpoints for the offline adhan engine, user calibration, and the month-wide
solve that finds THE DAY THE REGIMEN BREAKS.

Mount in api/main.py with:

    from api.calendar_routes import router as calendar_router
    app.include_router(calendar_router)

All the safety gates from main.py still apply: the solver refuses unverified
rules, no dose is ever generated, and nothing here releases an actionable
timetable. These endpoints return PROPOSALS and PROOFS for pharmacist review.
"""

from __future__ import annotations

import sys
from datetime import date as Date
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.adhan import CITIES, METHODS, Calibration, WindowImplausible, drift
from core.month import solve_month
from core.profiles import UnverifiedProfileError, load_profiles
from core.sensitivity import (
    DEFAULT_SENSITIVITY_CITIES,
    SENSITIVITY_PRESETS,
    compute_latitude_feasibility_matrix,
)
from core.solve import STANDING_ADVISORY
from api.prescription_support import PrescriptionRuleIn, resolve_profiles

router = APIRouter(tags=["calendar"])
PROFILES = load_profiles()


class CalibrationIn(BaseModel):
    """Set ONCE by the user. Every day of the fast derives from it."""

    city: str = "Riyadh"
    method: str = "UmmAlQura"
    fajr_offset_min: int = Field(0, ge=-60, le=60)
    maghrib_offset_min: int = Field(0, ge=-60, le=60)
    lat: float | None = None
    lon: float | None = None
    tz: str | None = None

    def to_calibration(self) -> Calibration:
        return Calibration(
            city=self.city,
            method=self.method,
            fajr_offset_min=self.fajr_offset_min,
            maghrib_offset_min=self.maghrib_offset_min,
            lat=self.lat,
            lon=self.lon,
            tz=self.tz,
        )


class MonthIn(BaseModel):
    calibration: CalibrationIn = CalibrationIn()
    start_date: Date
    days: int = Field(30, ge=1, le=40)
    medication_ids: list[str] = Field(default_factory=list)
    prescription_rules: list[PrescriptionRuleIn] = Field(default_factory=list, max_length=20)
    demo_mode: bool = True


class SensitivityIn(BaseModel):
    start_date: Date = Date(2026, 2, 18)
    days: int = Field(30, ge=1, le=40)
    cities: list[str] = Field(
        default_factory=lambda: list(DEFAULT_SENSITIVITY_CITIES),
        min_length=1,
        max_length=12,
    )
    medication_ids: list[str] = Field(default_factory=list)
    prescription_rules: list[PrescriptionRuleIn] = Field(default_factory=list, max_length=20)
    demo_mode: bool = True
    method: str | None = None


@router.get("/api/cities")
def cities():
    """Bundled cities. No geocoding API needed."""
    return [
        {"city": c, "lat": lat, "lon": lon, "tz": tz, "default_method": m}
        for c, (lat, lon, tz, m) in sorted(CITIES.items())
    ]


@router.get("/api/methods")
def methods():
    """
    Calculation methods. These DISAGREE, and the disagreement is real.

    Fajr is the sun at an angle below the horizon and the authorities pick
    different angles (MWL 18, Umm al-Qura 18.5, ISNA 15, Egyptian 19.5). Same
    city, same day, up to ~20 minutes apart. For an adhan app that is a
    rounding error. For HILAL it is a medication constraint that moves.
    """
    return sorted(METHODS.keys())


@router.post("/api/calibration/preview")
def preview(body: CalibrationIn, start_date: Date, days: int = 30):
    """
    Show the user their eating window across the whole fast, BEFORE any
    medication is involved. This is the calibration screen.

    THE DRIFT IS THE POINT. Fajr and Maghrib move every day, so the window
    moves every day, so feasibility moves every day.
    """
    try:
        d = drift(body.to_calibration(), start_date, days)
    except WindowImplausible as e:
        raise HTTPException(422, str(e))

    def row(dw):
        return {
            "date": dw.date.isoformat(),
            "fajr": dw.fajr,
            "maghrib": dw.maghrib,
            "eating_window_min": dw.window.eating_window_min,
            "fast_duration_min": dw.window.fast_duration_min,
        }

    return {
        "city": body.city,
        "method": body.method,
        "offsets": {
            "fajr_min": body.fajr_offset_min,
            "maghrib_min": body.maghrib_offset_min,
        },
        "days": d["days"],
        "first": row(d["first"]),
        "last": row(d["last"]),
        "shortest": row(d["shortest"]),
        "longest": row(d["longest"]),
        "window_shrinks_by_min": d["shrinks_by_min"],
        "skipped_days": d["skipped"],
        "high_latitude_days": d["high_latitude_days"],
        "all_days": [row(w) for w in d["windows"]],
    }


@router.post("/api/month/solve")
def month(body: MonthIn):
    """
    Solve the regimen for EVERY DAY of the fast.

    Returns first_failure - the day the regimen breaks. That single field is
    the most valuable output in the product, and no reminder app can produce it.
    """
    try:
        profiles = resolve_profiles(
            body.medication_ids, body.prescription_rules, PROFILES
        )
        m = solve_month(
            profiles,
            body.calibration.to_calibration(),
            body.start_date,
            body.days,
            demo_mode=body.demo_mode,
        )
    except KeyError as e:
        raise HTTPException(404, str(e))
    except (ValueError, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))          # THE GATE
    except WindowImplausible as e:
        raise HTTPException(422, str(e))

    if not m.days:
        raise HTTPException(422, "no plausible eating windows in that range")

    ff = m.first_failure
    tight = m.tightest
    referral_recommended = any(
        day.result.referral_recommended for day in m.days
    )
    fit_status = (
        "IMPOSSIBLE"
        if ff is not None
        else "TIGHT"
        if referral_recommended
        else "FITS"
    )

    return {
        "city": body.calibration.city,
        "method": body.calibration.method,
        "days_evaluated": len(m.days),
        "all_feasible": m.all_feasible,
        "all_infeasible": m.all_infeasible,
        "feasible_days": sum(1 for d in m.days if d.feasible),
        "summary": m.summary(),
        "fit_status": fit_status,
        "referral_recommended": referral_recommended,
        "advisory": STANDING_ADVISORY,
        "first_failure": None
        if ff is None
        else {
            "day_index": ff.day_index,
            "date": ff.day.date.isoformat(),
            "iftar": ff.day.maghrib,
            "eating_window_min": ff.day.window.eating_window_min,
            "fast_duration_min": ff.day.window.fast_duration_min,
            "blocking_constraints": ff.result.blocking_constraints,
            "proof": ff.result.proof,
        },
        "tightest_day": {
            "day_index": tight.day_index,
            "date": tight.day.date.isoformat(),
            "eating_window_min": tight.day.window.eating_window_min,
        },
        "approval_blocked": m.approval_blocked,
        "high_latitude_days": [
            {"day_index": d.day_index, "date": d.day.date.isoformat(),
             "note": d.day.note} for d in m.high_latitude_days
        ],
        "skipped_days": m.skipped,
        "escalations": m.days[0].result.escalations,
        "demo_warning": m.days[0].result.demo_warning,
        "notice": (
            "This is a feasibility forecast for the prescriber-authorised "
            "regimen. Timing facts may come from an eligible label profile or "
            "an explicitly confirmed prescription entry. HILAL has not "
            "generated or changed a dose. "
            + STANDING_ADVISORY
        ),
        "constraint_sources": [
            {
                "profile_id": profile.id,
                "medicine": profile.name_en,
                "status": profile.status.value,
                "provenance_note": profile.provenance_note,
            }
            for profile in profiles
        ],
        "calendar": [
            {
                "day_index": d.day_index,
                "date": d.day.date.isoformat(),
                "fajr": d.day.fajr,
                "maghrib": d.day.maghrib,
                "eating_window_min": d.day.window.eating_window_min,
                "feasible": d.feasible,
            }
            for d in m.days
        ],
    }


@router.get("/api/schedule/sensitivity/presets")
def sensitivity_presets():
    """Curated multi-latitude sensitivity presets for interactive analysis."""
    return {"presets": SENSITIVITY_PRESETS}


@router.post("/api/schedule/sensitivity")
def schedule_sensitivity(body: SensitivityIn):
    """Evaluate regimen feasibility across multiple latitudes and days."""
    try:
        profiles = resolve_profiles(
            body.medication_ids, body.prescription_rules, PROFILES
        )
        matrix = compute_latitude_feasibility_matrix(
            profiles,
            start_date=body.start_date,
            days=body.days,
            cities=body.cities,
            demo_mode=body.demo_mode,
            method_override=body.method,
        )
    except KeyError as e:
        raise HTTPException(404, str(e))
    except (ValueError, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))
    return {
        **matrix,
        "advisory": STANDING_ADVISORY,
        "notice": (
            "Multi-latitude feasibility sensitivity is a deterministic forecast "
            "for prescriber-authorised regimens. " + STANDING_ADVISORY
        ),
    }
