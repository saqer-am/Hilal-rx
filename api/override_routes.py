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

from fastapi import APIRouter, Depends, HTTPException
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
from api.auth_routes import enforce_demo_scope, pharmacist_display_name, require_verified_pharmacist

router = APIRouter(tags=["override"])


class RelaxIn(BaseModel):
    pharmacist: str | None = None
    overrides: list[dict]      # {profile_id, field_name, new_value, reason}


class PrescribeIn(BaseModel):
    pharmacist: str | None = None
    reason: str
    times: dict[str, list[int]]      # profile_id -> minutes-from-iftar


@router.get("/api/relaxable")
def relaxable():
    """Only these constraints may be relaxed. Everything else is off limits."""
    return sorted(RELAXABLE)


def build_overrides(body: RelaxIn, reviewer: str) -> list[Override]:
    try:
        return [
            Override(
                profile_id=o["profile_id"],
                field_name=o["field_name"],
                new_value=o["new_value"],
                reason=o.get("reason", ""),
                pharmacist=reviewer,
            )
            for o in body.overrides
        ]
    except KeyError as e:
        raise HTTPException(422, f"override missing field: {e}")


def relax_and_resolve(profiles, window, body: RelaxIn, demo_mode: bool, reviewer: str):
    """Apply the overrides, re-run the solver, return (result, provenance)."""
    from core.solve import solve

    ovs = build_overrides(body, reviewer)
    try:
        adjusted = apply_overrides(profiles, ovs)
    except (OverrideRefused, UnverifiedProfileError) as e:
        raise HTTPException(422, str(e))

    result = solve(adjusted, window, demo_mode=demo_mode)
    return result, provenance(ovs, None), ovs


def prescribe(profiles, body: PrescribeIn, reviewer: str):
    """The pharmacist sets the times by hand and takes responsibility."""
    ms = ManualSchedule(
        times=body.times, reason=body.reason, pharmacist=reviewer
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
    profiles = main_api._case_profiles(case)
    window = build_window(case["window"]["iftar"], case["window"]["suhoor_end"])
    return main_api, cid, case, profiles, window


@router.post("/api/review/{token}/relax")
def relax(token: str, body: RelaxIn, actor: dict = Depends(require_verified_pharmacist)):
    """
    RELAX: change the premise, then re-run the deterministic solver.

    If the adjusted premises are still infeasible, the case stays in review and
    the new blocking set is returned. HILAL never approves an impossible
    schedule just because a pharmacist relaxed one constraint.
    """
    main_api, cid, case, profiles, window = _case_context(token)
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])

    merged = {
        (item["profile_id"], item["field_name"]): item
        for item in case["review"].get("override_specs", [])
    }
    for item in body.overrides:
        if "profile_id" not in item or "field_name" not in item:
            raise HTTPException(422, "override requires profile_id and field_name")
        merged[(item["profile_id"], item["field_name"])] = item
    combined = RelaxIn(overrides=list(merged.values()))

    try:
        result, prov, ovs = relax_and_resolve(
            profiles,
            window,
            combined,
            demo_mode=case["demo_mode"],
            reviewer=pharmacist_display_name(actor),
        )
    except OverrideRefused as e:
        raise HTTPException(422, str(e))

    case["result"] = result
    case["review"]["override_changes"] = [o.describe() for o in ovs]
    case["review"]["override_specs"] = list(merged.values())
    case["status"] = (
        "APPROVED_WITH_OVERRIDE" if result.feasible else "PHARMACIST_REVIEW_REQUIRED"
    )
    if result.feasible:
        case["review"]["override_provenance"] = prov
        case["review"]["decided_at"] = case["review"]["override_provenance"]["at"]
        case["review"]["decision_note"] = (
            "A pharmacist re-ran the timing check after documenting "
            f"{len(ovs)} patient-specific timing rule change(s)."
        )
        case["review"]["reviewer_user_id"] = actor["id"]
        case["review"]["reviewer"] = pharmacist_display_name(actor)
        main_api.TOKENS.pop(hashlib.sha256(token.encode()).hexdigest(), None)
    else:
        case["review"].pop("override_provenance", None)
    main_api._audit(
        case,
        pharmacist_display_name(actor),
        "OVERRIDE_RELAXED",
        "; ".join(case["review"]["override_changes"]),
    )

    view = main_api._view(cid, pharmacist=True)
    view["reviewer"] = pharmacist_display_name(actor)
    view["review_status"] = main_api._review_status(case)
    view["conversation"] = case["review"].get("messages", [])
    if result.feasible:
        view["automation"] = main_api._emit_review_completed(case)
    return view


@router.post("/api/review/{token}/prescribe")
def prescribe_times(
    token: str,
    body: PrescribeIn,
    actor: dict = Depends(require_verified_pharmacist),
):
    """
    PRESCRIBE: the pharmacist hand-sets times and owns the decision.

    This does not run the solver, but it still enforces the profile verification
    gate. Nobody can prescribe against unverified rule scaffolding in production.
    """
    main_api, cid, case, profiles, window = _case_context(token)
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])

    try:
        gate(profiles, demo_mode=case["demo_mode"])
        manual, prov = prescribe(profiles, body, pharmacist_display_name(actor))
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
    case["review"]["reviewer_user_id"] = actor["id"]
    case["review"]["reviewer"] = pharmacist_display_name(actor)
    case["review"]["decision_note"] = (
        "The pharmacist recorded a patient-specific timing plan. "
        f"Reason: {body.reason.strip()}"
    )
    main_api._audit(
        case,
        pharmacist_display_name(actor),
        "PHARMACIST_PRESCRIBED",
        body.reason,
    )

    view = main_api._view(cid, pharmacist=True)
    view["reviewer"] = pharmacist_display_name(actor)
    view["review_status"] = main_api._review_status(case)
    view["conversation"] = case["review"].get("messages", [])
    view["automation"] = main_api._emit_review_completed(case)
    return view
