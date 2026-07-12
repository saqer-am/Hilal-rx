"""
HILAL Rx - api/override_routes.py

PHARMACIST AUTHORITY, over the wire.

    POST /api/review/{token}/relax        loosen constraints -> re-solve
    POST /api/review/{token}/prescribe    set times by hand -> human owns it

Mount:  app.include_router(override_router)

An override CHANGES THE PREMISE. It does not overrule the arithmetic. Nobody
makes 12 hours fit into 9. What it does is let a named clinician say "this
constraint is a guideline, not a limit, for this patient" - and then the
arithmetic is re-run honestly against the new premise, and the schedule carries
that provenance forever.
"""
from __future__ import annotations

import hashlib
import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.override import (
    RELAXABLE,
    ManualSchedule,
    Override,
    OverrideRefused,
    apply_overrides,
    provenance,
)
from core.profiles import UnverifiedProfileError, gate
from core.solve import Dose, SolveResult
from core.window import build_window

router = APIRouter(tags=["override"])


class RelaxIn(BaseModel):
    pharmacist: str
    overrides: list[dict]      # {profile_id, field_name, new_value, reason}


class PrescribeIn(BaseModel):
    pharmacist: str
    reason: str
    times: dict[str, list[int]]      # profile_id -> minutes-from-iftar


@router.get("/api/relaxable")
def relaxable():
    """Only these constraints may be relaxed. Everything else is off limits."""
    return sorted(RELAXABLE)


def build_overrides(body: RelaxIn) -> list[Override]:
    try:
        return [
            Override(
                profile_id=o["profile_id"],
                field_name=o["field_name"],
                new_value=o["new_value"],
                reason=o.get("reason", ""),
                pharmacist=body.pharmacist,
            )
            for o in body.overrides
        ]
    except KeyError as e:
        raise HTTPException(422, f"override missing field: {e}")


def relax_and_resolve(profiles, window, body: RelaxIn, demo_mode: bool):
    """Apply the overrides, re-run the solver, return (result, provenance)."""
    from core.solve import solve

    ovs = build_overrides(body)
    try:
        adjusted = apply_overrides(profiles, ovs)
    except (OverrideRefused, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))

    result = solve(adjusted, window, demo_mode=demo_mode)
    return result, provenance(ovs, None), ovs


def prescribe(profiles, body: PrescribeIn):
    """The pharmacist sets the times by hand and takes responsibility."""
    ms = ManualSchedule(
        times=body.times, reason=body.reason, pharmacist=body.pharmacist
    )
    try:
        ms.validate(profiles)
    except (OverrideRefused, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))
    return ms, provenance([], ms)


def _case_context(token: str):
    """
    Import api.main lazily to avoid a module-import cycle. The token gate,
    expiry check, case store and audit trail remain owned by api.main.
    """
    from api import main as main_api

    cid, case = main_api._case_for_token(token)
    profiles = [main_api.PROFILES[i] for i in case["medication_ids"]]
    window = build_window(case["window"]["iftar"], case["window"]["suhoor_end"])
    return main_api, cid, case, profiles, window


@router.post("/api/review/{token}/relax")
def relax(token: str, body: RelaxIn):
    """
    RELAX: change the premise, then re-run the deterministic solver.

    If the adjusted premises are still infeasible, the case stays in review and
    the new blocking set is returned. HILAL never approves an impossible
    schedule just because a pharmacist relaxed one constraint.
    """
    main_api, cid, case, profiles, window = _case_context(token)

    try:
        result, prov, ovs = relax_and_resolve(
            profiles, window, body, demo_mode=case["demo_mode"]
        )
    except OverrideRefused as e:
        raise HTTPException(422, str(e))

    case["result"] = result
    case["review"]["override_provenance"] = prov
    case["review"]["override_changes"] = [o.describe() for o in ovs]
    case["status"] = (
        "APPROVED_WITH_OVERRIDE" if result.feasible else "PHARMACIST_REVIEW_REQUIRED"
    )
    if result.feasible:
        case["review"]["decided_at"] = case["review"]["override_provenance"]["at"]
        main_api.TOKENS.pop(hashlib.sha256(token.encode()).hexdigest(), None)
    main_api._audit(
        case,
        "pharmacist",
        "OVERRIDE_RELAXED",
        "; ".join(case["review"]["override_changes"]),
    )

    return main_api._view(cid, pharmacist=True)


@router.post("/api/review/{token}/prescribe")
def prescribe_times(token: str, body: PrescribeIn):
    """
    PRESCRIBE: the pharmacist hand-sets times and owns the decision.

    This does not run the solver, but it still enforces the profile verification
    gate. Nobody can prescribe against unverified rule scaffolding in production.
    """
    main_api, cid, case, profiles, window = _case_context(token)

    try:
        gate(profiles, demo_mode=case["demo_mode"])
        manual, prov = prescribe(profiles, body)
    except (OverrideRefused, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))

    schedule: list[Dose] = []
    by_id = {p.id: p for p in profiles}
    for pid, times in manual.times.items():
        p = by_id[pid]
        for i, t in enumerate(times):
            schedule.append(
                Dose(
                    profile_id=p.id,
                    name_en=p.name_en,
                    name_ar=p.name_ar,
                    index=i,
                    t=t,
                    wall=window.to_wall(t),
                    rationale=(
                        f"hand-set by {manual.pharmacist}; "
                        f"pharmacist-owned schedule: {manual.reason}"
                    ),
                )
            )
    schedule.sort(key=lambda d: d.t)

    case["result"] = SolveResult(
        feasible=True,
        schedule=schedule,
        demo_warning=case["result"].demo_warning,
        escalations=case["result"].escalations,
        status="PHARMACIST_PRESCRIBED",
    )
    case["status"] = "PHARMACIST_PRESCRIBED"
    case["review"]["override_provenance"] = prov
    case["review"]["decided_at"] = prov["at"]
    main_api.TOKENS.pop(hashlib.sha256(token.encode()).hexdigest(), None)
    main_api._audit(case, "pharmacist", "PHARMACIST_PRESCRIBED", body.reason)

    return main_api._view(cid, pharmacist=True)
