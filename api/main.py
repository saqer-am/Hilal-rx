"""
HILAL Rx - api/main.py

FastAPI service.  uvicorn api.main:app --reload --host 0.0.0.0 --port 8000

THE GATES ARE HERE, SERVER-SIDE. Not in the UI.
Hiding a button in Lovable is not a gate. If the endpoint would honour the
call, the gate does not exist.

State machine:
    DRAFT -> SOLVER_COMPLETE -> PHARMACIST_REVIEW_REQUIRED
          -> APPROVED / REVISED / REJECTED -> CALENDAR_REMINDERS_CREATED
"""

from __future__ import annotations

import hashlib
import secrets
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.fixtures import patients as fixture_patients
from core.fixtures import windows as fixture_windows
from core.profiles import UnverifiedProfileError, load_profiles
from core.solve import solve
from core.window import build_window

app = FastAPI(title="HILAL Rx", version="0.1.0")

# Lovable calls this from the browser. Set CORS on DAY 1, not day 5.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],          # tighten before any real use
    allow_methods=["*"],
    allow_headers=["*"],
)

PROFILES = load_profiles()
CASES: dict[str, dict] = {}
TOKENS: dict[str, str] = {}       # sha256(token) -> case_id

RESCUES = {"demo_od_rescue": "Once-daily equivalent formulation"}


def _audit(case: dict, actor: str, action: str, detail: str = "") -> None:
    case["audit"].append(
        {
            "ts": datetime.now(timezone.utc).isoformat(),
            "actor": actor,
            "action": action,
            "detail": detail,
        }
    )


def _constraint_lines(p) -> list[str]:
    lines = [f"Route: {p.route}", f"Doses per day: {p.doses_per_day}"]

    if p.forced_anchor:
        lines.append(f"Anchor: {p.forced_anchor}")
    if p.food_state.value != "any":
        lines.append(f"Food state: {p.food_state.value.replace('_', ' ')}")
    if p.min_gap_after_food_min:
        lines.append(f"Minimum gap after food: {p.min_gap_after_food_min} min")
    if p.min_gap_before_food_min:
        lines.append(f"Minimum gap before food: {p.min_gap_before_food_min} min")
    if p.min_interval_min:
        lines.append(f"Minimum interval: {p.min_interval_min} min")
    if p.max_interval_min:
        lines.append(f"Maximum interval: {p.max_interval_min} min")
    if p.preferred_window:
        lines.append(f"Preference: {p.preferred_window} in eating window")
    if p.spacing_conflicts:
        for sc in p.spacing_conflicts:
            lines.append(
                f"Spacing: >= {sc.min_separation_h:g} h from tag '{sc.with_tag}'"
            )
    if p.fasting_hazard:
        lines.append(f"Escalation flag: {p.fasting_hazard}")
    if "narrow_therapeutic_index" in p.tags:
        lines.append("Escalation flag: narrow therapeutic index")

    return lines


def _profile_payload(p) -> dict:
    return {
        "id": p.id,
        "name_en": p.name_en,
        "name_ar": p.name_ar,
        "route": p.route,
        "doses_per_day": p.doses_per_day,
        "food_state": p.food_state.value,
        "min_gap_after_food_min": p.min_gap_after_food_min,
        "min_gap_before_food_min": p.min_gap_before_food_min,
        "min_interval_min": p.min_interval_min,
        "max_interval_min": p.max_interval_min,
        "forced_anchor": p.forced_anchor,
        "preferred_window": p.preferred_window,
        "fasting_hazard": p.fasting_hazard,
        "tags": p.tags,
        "spacing_conflicts": [sc.__dict__ for sc in p.spacing_conflicts],
        "status": p.status.value,
        "source_document": p.source_document,
        "source_section": p.source_section,
        "rule_version": p.rule_version,
        "verified_by": p.verified_by,
        "verified_at": p.verified_at,
        "escalates": p.escalates,
        "constraint_summary": _constraint_lines(p),
    }


class CaseIn(BaseModel):
    city: str = "Riyadh"
    iftar: str = "18:12"
    suhoor_end: str = "05:04"
    window_key: str | None = None
    medication_ids: list[str]
    demo_mode: bool = True
    auto_refer: bool = False


@app.post("/api/case")
def create_case(body: CaseIn):
    if not body.medication_ids:
        raise HTTPException(422, "at least one medication profile is required")

    missing = [m for m in body.medication_ids if m not in PROFILES]
    if missing:
        raise HTTPException(404, f"unknown medication profiles: {missing}")

    city = body.city
    iftar, suhoor_end = body.iftar, body.suhoor_end
    if body.window_key:
        all_windows = fixture_windows()
        if body.window_key not in all_windows:
            raise HTTPException(404, f"unknown window fixture: {body.window_key}")
        chosen = all_windows[body.window_key]
        city = chosen["city"]
        iftar, suhoor_end = chosen["iftar"], chosen["suhoor_end"]

    w = build_window(iftar, suhoor_end)
    profiles = [PROFILES[m] for m in body.medication_ids]

    try:
        result = solve(profiles, w, demo_mode=body.demo_mode)
    except UnverifiedProfileError as e:
        # THE GATE. Unverified rules never produce an actionable timetable.
        raise HTTPException(422, str(e))

    cid = secrets.token_urlsafe(8)
    CASES[cid] = {
        "case_id": cid,
        "status": result.status,
        "city": city,
        "window": w.as_dict(),
        "window_key": body.window_key,
        "medication_ids": body.medication_ids,
        "demo_mode": body.demo_mode,
        "result": result,
        "review": {},
        "audit": [],
    }
    _audit(CASES[cid], "system", "SOLVED",
           "feasible" if result.feasible else "UNSAT")

    if body.auto_refer:
        _issue_review_link(cid, CASES[cid], actor="system")

    return _view(cid, pharmacist=False)


def _view(cid: str, *, pharmacist: bool) -> dict:
    c = CASES[cid]
    r: object = c["result"]
    approved = c["status"] in ("APPROVED", "CALENDAR_REMINDERS_CREATED")

    out = {
        "case_id": cid,
        "status": c["status"],
        "city": c["city"],
        "window": c["window"],
        "window_key": c["window_key"],
        "medication_ids": c["medication_ids"],
        "medications": [_profile_payload(PROFILES[i]) for i in c["medication_ids"]],
        "feasible": r.feasible,
        "escalations": r.escalations,
        "demo_warning": r.demo_warning,
        "blocking_constraints": r.blocking_constraints,
        "proof": r.proof,
        "review_url": c.get("review", {}).get("review_url"),
        "refer_endpoint": f"/api/case/{cid}/refer",
        "reminders_endpoint": f"/api/case/{cid}/reminders",
    }

    # GATE: the patient never sees actionable times before approval.
    if approved or pharmacist:
        out["schedule"] = [d.__dict__ for d in r.schedule]
    else:
        out["schedule"] = None
        out["notice"] = (
            "DRAFT - NOT APPROVED. Constraints shown for pharmacist review. "
            "No actionable medication times are released until a pharmacist "
            "has approved this case."
        )
    return out


@app.get("/api/case/{cid}")
def get_case(cid: str):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    return _view(cid, pharmacist=False)


@app.post("/api/case/{cid}/refer")
def refer(cid: str):
    """Mint a single-use magic link. n8n picks this up and emails it."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    review = _issue_review_link(cid, CASES[cid], actor="patient")
    return review


def _issue_review_link(cid: str, c: dict, *, actor: str) -> dict:
    token = secrets.token_urlsafe(32)
    TOKENS[hashlib.sha256(token.encode()).hexdigest()] = cid
    review_url = f"/review/{token}"
    c["review"] = {
        "review_url": review_url,
        "expires_at": (datetime.now(timezone.utc) + timedelta(hours=72)).isoformat(),
        "decided_at": None,
    }
    c["status"] = "PHARMACIST_REVIEW_REQUIRED"
    _audit(c, actor, "REFERRED", "magic link issued")

    return {"review_url": review_url, "expires_in_h": 72}


def _case_for_token(token: str) -> tuple[str, dict]:
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    cid = TOKENS.get(token_hash)
    if not cid:
        raise HTTPException(403, "invalid or expired review link")
    case = CASES[cid]

    expires_at = case.get("review", {}).get("expires_at")
    if expires_at:
        try:
            expiry = datetime.fromisoformat(expires_at)
        except ValueError:
            TOKENS.pop(token_hash, None)
            raise HTTPException(403, "invalid or expired review link")
        if datetime.now(timezone.utc) > expiry:
            TOKENS.pop(token_hash, None)
            _audit(case, "system", "REVIEW_TOKEN_EXPIRED", "")
            raise HTTPException(403, "invalid or expired review link")

    return cid, case


@app.get("/api/review/{token}")
def review_view(token: str):
    cid, _ = _case_for_token(token)
    return _view(cid, pharmacist=True)     # pharmacist sees everything


class Decision(BaseModel):
    note: str = ""
    rescue_id: str | None = None


@app.post("/api/review/{token}/{decision}")
def decide(token: str, decision: str, body: Decision = Decision()):
    if decision not in ("approve", "revise", "reject", "select-rescue"):
        raise HTTPException(400, "unknown decision")
    cid, c = _case_for_token(token)

    if decision == "select-rescue":
        # GATE: only IDs in the pre-approved rescue database. Nothing generated.
        if body.rescue_id not in RESCUES:
            raise HTTPException(422, "rescue option is not in the approved database")

        ids = [i for i in c["medication_ids"] if i != "demo_tds_oral"]
        ids.append(body.rescue_id)
        w = build_window(c["window"]["iftar"], c["window"]["suhoor_end"])
        c["result"] = solve([PROFILES[i] for i in ids], w,
                            demo_mode=c["demo_mode"])
        c["medication_ids"] = ids
        c["status"] = "REVISED"
        _audit(c, "pharmacist", "RESCUE_SELECTED", body.rescue_id)
        return _view(cid, pharmacist=True)

    c["status"] = {"approve": "APPROVED",
                   "revise": "REVISED",
                   "reject": "REJECTED"}[decision]
    c["review"]["decided_at"] = datetime.now(timezone.utc).isoformat()
    TOKENS.pop(hashlib.sha256(token.encode()).hexdigest(), None)   # single use
    _audit(c, "pharmacist", c["status"], body.note)
    return _view(cid, pharmacist=True)


@app.post("/api/case/{cid}/reminders")
def reminders(cid: str):
    """GATE: reminders require approval. This is the most important gate here."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    c = CASES[cid]

    if c["status"] != "APPROVED":
        raise HTTPException(
            403,
            f"reminders require pharmacist approval. Case status is "
            f"{c['status']}. HILAL will not turn an unapproved computational "
            f"proposal into medication instructions.",
        )

    c["status"] = "CALENDAR_REMINDERS_CREATED"
    _audit(c, "system", "REMINDERS_CREATED", "")
    return {
        "status": c["status"],
        "events": [
            {"time": d.wall, "title": d.name_en} for d in c["result"].schedule
        ],
    }


@app.get("/api/case/{cid}/audit")
def audit(cid: str):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    return CASES[cid]["audit"]


@app.get("/api/profiles")
def profiles():
    return [_profile_payload(p) for p in PROFILES.values()]


@app.get("/api/windows")
def windows():
    return fixture_windows()


@app.get("/api/demo/patients")
def demo_patients():
    out = {}
    all_windows = fixture_windows()
    for key, p in fixture_patients().items():
        window_key = p["window"]
        out[key] = {
            **p,
            "key": key,
            "window_detail": all_windows.get(window_key),
            "medications": [_profile_payload(PROFILES[i]) for i in p["medication_ids"]],
        }
    return out


@app.get("/api/demo/patients/{key}")
def demo_patient(key: str):
    all_patients = demo_patients()
    if key not in all_patients:
        raise HTTPException(404, f"unknown demo patient: {key}")
    return all_patients[key]


@app.post("/api/demo/patients/{key}/case")
def create_demo_case(key: str):
    all_patients = fixture_patients()
    if key not in all_patients:
        raise HTTPException(404, f"unknown demo patient: {key}")
    p = all_patients[key]
    return create_case(
        CaseIn(
            window_key=p["window"],
            medication_ids=p["medication_ids"],
            demo_mode=True,
        )
    )
