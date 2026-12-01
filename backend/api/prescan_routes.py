"""
HILAL Rx - api/prescan_routes.py

THE PRE-RAMADAN CONSULTATION.

    POST /api/prescan          what does the arithmetic REQUIRE to cover the fast?
    POST /api/prescan/accept   pharmacist accepts, once, for the whole month

Mount:  app.include_router(prescan_router)

IDF-DAR says this review should happen ONE TO THREE MONTHS BEFORE the fast.
It barely happens, because by hand it takes forty-five minutes nobody has.
This does it in seconds, and hands the pharmacist ONE decision instead of
thirty.
"""
from __future__ import annotations

import sys
from datetime import date as Date
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.adhan import Calibration, WindowImplausible
from core.month import solve_month
from core.override import OverrideRefused, apply_overrides, provenance
from core.prescan import prescan
from core.profiles import UnverifiedProfileError, load_profiles
from core.solve import STANDING_ADVISORY
from api.prescription_support import PrescriptionRuleIn, resolve_profiles
from api.auth_routes import enforce_demo_scope, pharmacist_display_name, require_verified_pharmacist

router = APIRouter(tags=["prescan"])
PROFILES = load_profiles()


class CalIn(BaseModel):
    city: str = "Riyadh"
    method: str = "UmmAlQura"
    fajr_offset_min: int = Field(0, ge=-60, le=60)
    maghrib_offset_min: int = Field(0, ge=-60, le=60)

    def build(self) -> Calibration:
        return Calibration(
            city=self.city, method=self.method,
            fajr_offset_min=self.fajr_offset_min,
            maghrib_offset_min=self.maghrib_offset_min,
        )


class PreScanIn(BaseModel):
    calibration: CalIn = CalIn()
    start_date: Date
    days: int = Field(30, ge=1, le=40)
    medication_ids: list[str] = Field(default_factory=list)
    prescription_rules: list[PrescriptionRuleIn] = Field(default_factory=list, max_length=20)
    demo_mode: bool = True


class AcceptIn(PreScanIn):
    pharmacist: str | None = None
    reason: str


def _meds(ids, prescription_rules=None):
    try:
        return resolve_profiles(ids, prescription_rules or [], PROFILES)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.post("/api/prescan")
def scan(body: PreScanIn):
    """
    Solve the WHOLE fast. If it breaks, compute the MINIMUM relaxation of each
    blocking constraint that would cover EVERY day.

    Returns what the arithmetic REQUIRES. Not a recommendation.
    """
    try:
        meds = _meds(body.medication_ids, body.prescription_rules)
        s = prescan(meds, body.calibration.build(),
                    body.start_date, body.days, demo_mode=body.demo_mode)
    except UnverifiedProfileError as e:
        raise HTTPException(422, str(e))          # THE GATE
    except (KeyError, WindowImplausible) as e:
        raise HTTPException(422, str(e))

    return {
        "clean": s.clean,
        "resolvable": s.resolvable,
        "fit_status": (
            "FITS" if s.clean else "TIGHT" if s.resolvable else "IMPOSSIBLE"
        ),
        "feasible_days": s.feasible_days,
        "total_days": s.total_days,
        "first_failure_day": s.first_failure_day,
        "first_failure_date": s.first_failure_date,
        "tightest_day": s.tightest_day,
        "tightest_window_min": s.tightest_window_min,
        "summary": s.summary(),
        "requirements": [
            {
                "profile_id": r.profile_id,
                "medicine": r.medicine,
                "field_name": r.field_name,
                "current_min": r.current,
                "required_min": r.required,
                "delta_min": r.delta,
                "binding_day": r.binding_day,
                "binding_date": r.binding_date,
                "describe": r.describe(),
            }
            for r in s.requirements
        ],
        "unresolvable": s.unresolvable,
        "referral_recommended": not s.clean,
        "advisory": STANDING_ADVISORY,
        "notice": (
            "This is what the arithmetic REQUIRES. It is NOT a recommendation. "
            "HILAL does not judge whether the relaxation is clinically "
            "acceptable. A pharmacist decides."
        ),
        "constraint_sources": [
            {
                "profile_id": profile.id,
                "medicine": profile.name_en,
                "status": profile.status.value,
                "provenance_note": profile.provenance_note,
            }
            for profile in meds
        ],
    }


@router.post("/api/prescan/accept")
def accept(body: AcceptIn, actor: dict = Depends(require_verified_pharmacist)):
    """
    The pharmacist accepts the required relaxations - ONCE, before the fast -
    and HILAL re-solves every day. Their name and reason are recorded on the
    resulting schedule, permanently.
    """
    enforce_demo_scope(actor, demo_mode=body.demo_mode)
    if not body.reason.strip():
        raise HTTPException(422, "a clinical reason is required")

    reviewer = pharmacist_display_name(actor)

    meds = _meds(body.medication_ids, body.prescription_rules)
    cal = body.calibration.build()

    try:
        s = prescan(meds, cal, body.start_date, body.days, demo_mode=body.demo_mode)
    except (UnverifiedProfileError, KeyError, WindowImplausible) as e:
        raise HTTPException(422, str(e))

    if not s.requirements:
        raise HTTPException(422, "nothing to accept: no relaxation would help")

    ovs = [r.to_override(reviewer, body.reason) for r in s.requirements]
    try:
        adjusted = apply_overrides(meds, ovs)
        m = solve_month(adjusted, cal, body.start_date, body.days,
                        demo_mode=body.demo_mode)
    except (OverrideRefused, UnverifiedProfileError, KeyError, WindowImplausible) as e:
        raise HTTPException(422, str(e))
    prov = provenance(ovs, None)

    return {
        "status": prov["kind"],              # APPROVED_WITH_OVERRIDE
        "fit_status": "FITS",
        "clean": prov["clean"],              # False - and it says so
        "banner": prov["banner"],
        "changes": prov["changes"],
        "feasible_days": sum(1 for d in m.days if d.feasible),
        "total_days": len(m.days),
        "all_feasible": m.all_feasible,
        "reviewer": reviewer,
        "advisory": STANDING_ADVISORY,
        "calendar": [
            {"day_index": d.day_index, "date": d.day.date.isoformat(),
             "iftar": d.day.maghrib, "feasible": d.feasible}
            for d in m.days
        ],
    }
