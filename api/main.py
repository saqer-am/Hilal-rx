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

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.profiles import UnverifiedProfileError, load_profiles
from core.solve import solve
from core.window import build_window
from api.prescription_support import PrescriptionRuleIn, resolve_profiles

app = FastAPI(title="HILAL Rx", version="0.1.0")

# Lovable and other browser clients call the API from a different origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    allow_credentials=False,
)


@app.get("/")
def root():
    return {
        "app": "HILAL Rx",
        "status": "ok",
        "docs": "/docs",
        "endpoints": [
            "/api/profiles", "/api/cities", "/api/methods",
            "/api/case", "/api/month/solve", "/api/relaxable",
            "/api/medicines/search", "/api/medicines/{id}",
            "/api/medicines/{id}/clinical",
            "/api/medicines/catalogue/status",
            "/api/prescan", "/api/prescan/accept",
            "/api/intelligence/status",
            "/api/intelligence/mirror/compile",
            "/api/intelligence/clinic/scan",
            "/api/intelligence/clinic/notify",
            "/api/intelligence/rescue/parse",
            "/api/intelligence/rescue/recover",
            "/api/intelligence/journey/parse",
            "/api/intelligence/journey/audit",
            "/api/evidence/manifest",
            "/api/auth/login",
            "/api/auth/me",
            "/api/pharmacist/dashboard",
            "/api/pharmacies/nearby",
            "/api/pharmacy-outreach/draft",
            "/api/demo/reset",
        ],
    }

from api.auth_routes import (
    current_user,
    demo_auth_enabled,
    enforce_demo_scope,
    pharmacist_display_name,
    require_verified_pharmacist,
    router as auth_router,
)  # noqa: E402
from api.calendar_routes import router as calendar_router  # noqa: E402
from api.evidence_routes import router as evidence_router  # noqa: E402
from api.intelligence_routes import router as intelligence_router  # noqa: E402
from api.medicine_routes import router as medicine_router  # noqa: E402
from api.override_routes import router as override_router  # noqa: E402
from api.outreach_routes import router as outreach_router  # noqa: E402
from api.pharmacy_routes import router as pharmacy_router  # noqa: E402
from api.prescan_routes import router as prescan_router  # noqa: E402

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


class CaseIn(BaseModel):
    city: str = "Riyadh"
    iftar: str = "18:12"
    suhoor_end: str = "05:04"
    medication_ids: list[str] = Field(default_factory=list)
    prescription_rules: list[PrescriptionRuleIn] = Field(default_factory=list, max_length=20)
    demo_mode: bool = True


@app.post("/api/case")
def create_case(body: CaseIn):
    w = build_window(body.iftar, body.suhoor_end)
    try:
        profiles = resolve_profiles(
            body.medication_ids, body.prescription_rules, PROFILES
        )
        result = solve(profiles, w, demo_mode=body.demo_mode)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except UnverifiedProfileError as e:
        # THE GATE. Unverified rules never produce an actionable timetable.
        raise HTTPException(422, str(e))

    cid = secrets.token_urlsafe(8)
    CASES[cid] = {
        "case_id": cid,
        "status": result.status,
        "window": w.as_dict(),
        "medication_ids": [profile.id for profile in profiles],
        "profiles": {profile.id: profile for profile in profiles},
        "demo_mode": body.demo_mode,
        "result": result,
        "review": {},
        "audit": [],
    }
    _audit(CASES[cid], "system", "SOLVED",
           "feasible" if result.feasible else "UNSAT")
    return _view(cid, pharmacist=False)


def _case_profiles(case: dict):
    stored = case.get("profiles")
    if stored:
        return [stored[profile_id] for profile_id in case["medication_ids"]]
    return [PROFILES[profile_id] for profile_id in case["medication_ids"]]


def _view(cid: str, *, pharmacist: bool) -> dict:
    c = CASES[cid]
    r: object = c["result"]
    approved = c["status"] in (
        "APPROVED",
        "APPROVED_WITH_OVERRIDE",
        "PHARMACIST_PRESCRIBED",
        "CALENDAR_REMINDERS_CREATED",
    )

    out = {
        "case_id": cid,
        "case_label": c.get("case_label"),
        "demo_story": c.get("demo_story"),
        "status": c["status"],
        "window": c["window"],
        "feasible": r.feasible,
        "escalations": r.escalations,
        "demo_warning": r.demo_warning,
        "fit_status": r.fit_status,
        "referral_recommended": r.referral_recommended,
        "advisory": r.advisory,
        "blocking_constraints": r.blocking_constraints,
        "proof": r.proof,
        "provenance": c.get("review", {}).get("override_provenance"),
    }

    # A valid arithmetic fit is visible immediately. Approval remains relevant
    # to overrides, prescribed schedules, and downstream reminder release.
    if r.feasible or approved or pharmacist:
        out["schedule"] = [d.__dict__ for d in r.schedule]
        if not approved and not pharmacist:
            out["notice"] = (
                "This timetable satisfies the recorded timing constraints for "
                "the prescriber-authorised regimen. The case provenance shows "
                "whether each constraint came from a reviewed product label or "
                "a patient-confirmed prescription entry. "
                + r.advisory
            )
    else:
        out["schedule"] = None
        out["notice"] = (
            "No valid timetable fits the recorded constraints. Review the "
            "arithmetic proof and discuss the regimen with a pharmacist or "
            "prescriber. "
            + r.advisory
        )
    if pharmacist:
        case_profiles = _case_profiles(c)
        out["medications"] = [
            {
                "profile_id": profile.id,
                "name_en": profile.name_en,
                "name_ar": profile.name_ar,
                "doses_per_day": profile.doses_per_day,
                "min_interval_min": profile.min_interval_min,
                "max_interval_min": profile.max_interval_min,
                "min_gap_after_food_min": profile.min_gap_after_food_min,
                "min_gap_before_food_min": profile.min_gap_before_food_min,
                "food_state": profile.food_state.value,
                "forced_anchor": profile.forced_anchor,
                "constraint_status": profile.status.value,
                "provenance_note": profile.provenance_note,
            }
            for profile in case_profiles
        ]
        out["pending_override_changes"] = c.get("review", {}).get(
            "override_changes", []
        )
    return out


@app.get("/api/case/{cid}")
def get_case(cid: str):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    return _view(cid, pharmacist=False)


class ReferIn(BaseModel):
    pharmacist_queue_id: str = "demo-pharmacy"
    patient_message: str = Field(default="", max_length=1000)


@app.post("/api/case/{cid}/refer")
def refer(
    cid: str,
    body: ReferIn = ReferIn(),
    actor: dict = Depends(current_user),
):
    """Mint a single-use magic link. n8n picks this up and emails it."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    c = CASES[cid]
    enforce_demo_scope(actor, demo_mode=c["demo_mode"])

    previous_token = c.get("review", {}).get("review_token")
    if previous_token:
        TOKENS.pop(hashlib.sha256(previous_token.encode()).hexdigest(), None)

    token = secrets.token_urlsafe(32)
    TOKENS[hashlib.sha256(token.encode()).hexdigest()] = cid
    referred_at = datetime.now(timezone.utc).isoformat()
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=72)).isoformat()
    c["review"] = {
        # Kept only in ephemeral server memory so the assigned queue can open
        # the same single-use handoff that was issued to the patient.
        "review_token": token,
        "referred_at": referred_at,
        "opened_at": None,
        "expires_at": expires_at,
        "decided_at": None,
        "decision_note": None,
        "queue_id": body.pharmacist_queue_id,
        "patient_user_id": actor["id"] if actor.get("role") == "PATIENT" else None,
        "messages": [],
    }
    patient_message = body.patient_message.strip()
    if patient_message:
        c["review"]["messages"].append(
            {
                "id": secrets.token_urlsafe(6),
                "sent_at": referred_at,
                "sender_role": "PATIENT",
                "sender_name": actor.get("legal_name") or "Patient",
                "text": patient_message,
            }
        )
    c["status"] = "PHARMACIST_REVIEW_REQUIRED"
    _audit(
        c,
        actor.get("email", actor["id"]),
        "REFERRED",
        f"review link issued by authenticated {actor['role'].lower()}",
    )

    return {
        "case_id": cid,
        "status": "WAITING",
        "review_url": f"/review/{token}",
        "status_url": f"/api/case/{cid}/review-status",
        "expires_at": expires_at,
        "expires_in_h": 72,
    }


@app.post("/api/demo/reset")
def reset_demo_showcase(actor: dict = Depends(current_user)):
    """Build a repeatable, synthetic patient-to-pharmacist demonstration."""
    if not demo_auth_enabled() or not actor.get("demo_account"):
        raise HTTPException(404, "demonstration setup is not enabled")
    if actor.get("role") != "PATIENT":
        raise HTTPException(403, "the synthetic patient session must prepare the demonstration")

    removable = {
        case_id
        for case_id, case in CASES.items()
        if case.get("demo_mode")
        and (
            case.get("review", {}).get("patient_user_id") == actor["id"]
            or case.get("review", {}).get("queue_id") == "demo-pharmacy"
        )
    }
    for token_hash, case_id in list(TOKENS.items()):
        if case_id in removable:
            TOKENS.pop(token_hash, None)
    for case_id in removable:
        CASES.pop(case_id, None)

    scenario_specs = [
        {
            "id": "patient-handoff",
            "case_label": "Amina - fasting-risk timing check",
            "demo_story": (
                "A patient asks whether the recorded meal-linked timings are suitable. "
                "Use this case to demonstrate private messaging and an agreed plan."
            ),
            "body": CaseIn(
                city="Riyadh",
                iftar="17:42",
                suhoor_end="05:13",
                medication_ids=["metformin_500_bd", "gliclazide_mr_od"],
                demo_mode=True,
            ),
            "patient_message": (
                "I usually eat iftar at sunset and suhoor around 04:45. "
                "Please check the proposed times before Ramadan."
            ),
            "patient_view": {
                "calibration": {
                    "city": "Riyadh",
                    "method": "UmmAlQura",
                    "fajr_offset_min": 0,
                    "maghrib_offset_min": 0,
                },
                "start_date": "2027-02-07",
                "days": 29,
                "medication_ids": ["metformin_500_bd", "gliclazide_mr_od"],
            },
            "presenter_note": (
                "Open as the patient first, then switch to the pharmacist queue. "
                "Reply to the patient and agree the valid timing plan."
            ),
        },
        {
            "id": "clean-agreement",
            "case_label": "Yusuf - straightforward timing agreement",
            "demo_story": (
                "A valid timetable satisfies all recorded timing constraints. "
                "Use this case to demonstrate rapid review and reminder release."
            ),
            "body": CaseIn(
                city="Riyadh",
                iftar="17:42",
                suhoor_end="05:13",
                medication_ids=["metformin_500_bd", "atorvastatin_20_od"],
                demo_mode=True,
            ),
            "patient_message": "Please confirm that these times fit my recorded prescription.",
            "patient_view": {
                "calibration": {
                    "city": "Riyadh",
                    "method": "UmmAlQura",
                    "fajr_offset_min": 0,
                    "maghrib_offset_min": 0,
                },
                "start_date": "2027-02-07",
                "days": 29,
                "medication_ids": ["metformin_500_bd", "atorvastatin_20_od"],
            },
            "presenter_note": (
                "Approve the unchanged timetable, return to the patient view, "
                "and add the reviewed times to the calendar."
            ),
        },
        {
            "id": "bounded-authority",
            "case_label": "Noor - arithmetic constraint review",
            "demo_story": (
                "The original illustrative constraints do not fit a nine-hour eating window. "
                "Use this case to show that one documented change is still insufficient."
            ),
            "body": CaseIn(
                city="London",
                iftar="19:00",
                suhoor_end="04:00",
                medication_ids=["demo_tds_oral"],
                demo_mode=True,
            ),
            "patient_message": (
                "My eating window is only nine hours. Please show me exactly what would need "
                "clinical review rather than guessing new times."
            ),
            "patient_view": {
                "calibration": {
                    "city": "London",
                    "method": "MWL",
                    "fajr_offset_min": 0,
                    "maghrib_offset_min": 0,
                },
                "start_date": "2026-07-15",
                "days": 30,
                "medication_ids": ["demo_tds_oral"],
            },
            "presenter_note": (
                "Change the minimum interval to 270 minutes first; HILAL must still refuse. "
                "Then set the maximum interval to 960 minutes and show the re-solved provenance."
            ),
        },
    ]

    scenarios = []
    for spec in scenario_specs:
        created = create_case(spec["body"])
        case_id = created["case_id"]
        CASES[case_id]["case_label"] = spec["case_label"]
        CASES[case_id]["demo_story"] = spec["demo_story"]
        referral = refer(
            case_id,
            ReferIn(patient_message=spec["patient_message"]),
            actor,
        )
        scenarios.append(
            {
                "id": spec["id"],
                "case_id": case_id,
                "case_label": spec["case_label"],
                "demo_story": spec["demo_story"],
                "fit_status": created["fit_status"],
                "feasible": created["feasible"],
                "medication_ids": spec["body"].medication_ids,
                "review_url": referral["review_url"],
                "status_url": referral["status_url"],
                "expires_at": referral["expires_at"],
                "patient_view": spec["patient_view"],
                "presenter_note": spec["presenter_note"],
            }
        )

    return {
        "status": "READY",
        "reset_at": datetime.now(timezone.utc).isoformat(),
        "patient_name": actor.get("legal_name") or "Demo Patient",
        "pharmacist_name": "Dr Rayan Al-Anezi",
        "queue_id": "demo-pharmacy",
        "scenarios": scenarios,
        "notice": "Synthetic demonstration cases only. No real patient data is present.",
    }


def _review_status(case: dict) -> dict:
    review = case.get("review", {})
    expires_at = review.get("expires_at")
    expired = False
    if expires_at and not review.get("decided_at"):
        try:
            expired = datetime.now(timezone.utc) > datetime.fromisoformat(expires_at)
        except ValueError:
            expired = True

    status = case["status"]
    if expired:
        state = "EXPIRED"
        label = "Review link expired"
        message = "Send the plan again to create a new pharmacist review."
    elif status == "PHARMACIST_REVIEW_REQUIRED":
        state = "OPENED" if review.get("opened_at") else "WAITING"
        label = "Pharmacist reviewing" if state == "OPENED" else "Sent to pharmacy"
        message = (
            "A pharmacist has opened your timing plan."
            if state == "OPENED"
            else "Your timing plan is waiting in the pharmacy review queue."
        )
    elif status in {
        "APPROVED",
        "APPROVED_WITH_OVERRIDE",
        "PHARMACIST_PRESCRIBED",
        "CALENDAR_REMINDERS_CREATED",
    }:
        state = "APPROVED"
        label = "Timing plan agreed"
        message = "The pharmacist has completed this timing review."
    elif status == "REVISED":
        state = "CHANGES_REQUESTED"
        label = "Prescription review requested"
        message = "The pharmacist needs the prescription or treatment plan to be reviewed."
    elif status == "REJECTED":
        state = "NOT_AGREED"
        label = "No fasting timetable agreed"
        message = "The pharmacist could not agree a safe fasting timetable for this regimen."
    else:
        state = "NOT_SENT"
        label = "Not sent"
        message = "This plan has not been sent to a pharmacy."

    return {
        "case_id": case["case_id"],
        "state": state,
        "label": label,
        "message": message,
        "referred_at": review.get("referred_at"),
        "opened_at": review.get("opened_at"),
        "decided_at": review.get("decided_at"),
        "reviewer": review.get("reviewer"),
        "decision_note": review.get("decision_note"),
        "expires_at": expires_at,
        "can_create_reminders": status in {
            "APPROVED",
            "APPROVED_WITH_OVERRIDE",
            "PHARMACIST_PRESCRIBED",
            "CALENDAR_REMINDERS_CREATED",
        },
        "message_count": len(review.get("messages", [])),
    }


@app.get("/api/case/{cid}/review-status")
def case_review_status(cid: str):
    """Privacy-limited patient status; never returns medicines or dose times."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    return _review_status(CASES[cid])


class CaseMessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


def _message_text(body: CaseMessageIn) -> str:
    text = body.text.strip()
    if not text:
        raise HTTPException(422, "A message cannot be empty")
    return text


def _conversation(case: dict) -> dict:
    return {
        "case_id": case["case_id"],
        "messages": case.get("review", {}).get("messages", []),
        "status": _review_status(case),
    }


def _require_patient_case(case: dict, actor: dict) -> None:
    if actor.get("role") != "PATIENT":
        raise HTTPException(403, "patient account required")
    if case.get("review", {}).get("patient_user_id") != actor.get("id"):
        raise HTTPException(403, "this case belongs to a different patient account")


@app.get("/api/case/{cid}/conversation")
def patient_conversation(cid: str, actor: dict = Depends(current_user)):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    return _conversation(case)


@app.post("/api/case/{cid}/conversation")
def patient_message(cid: str, body: CaseMessageIn, actor: dict = Depends(current_user)):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    text = _message_text(body)
    message = {
        "id": secrets.token_urlsafe(6),
        "sent_at": datetime.now(timezone.utc).isoformat(),
        "sender_role": "PATIENT",
        "sender_name": actor.get("legal_name") or "Patient",
        "text": text,
    }
    case["review"].setdefault("messages", []).append(message)
    _audit(case, actor.get("email", actor["id"]), "PATIENT_MESSAGE", message["text"])
    return _conversation(case)


@app.get("/api/case/{cid}/review-result")
def patient_review_result(cid: str, actor: dict = Depends(current_user)):
    """Owner-only reviewed outcome, including agreed times and provenance."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    status = _review_status(case)
    if status["state"] not in {"APPROVED", "CHANGES_REQUESTED", "NOT_AGREED"}:
        raise HTTPException(409, "the pharmacist review is not complete")
    view = _view(cid, pharmacist=False)
    view["review_status"] = status
    return view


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
def review_view(token: str, actor: dict = Depends(require_verified_pharmacist)):
    cid, case = _case_for_token(token)
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])
    if not case["review"].get("opened_at"):
        case["review"]["opened_at"] = datetime.now(timezone.utc).isoformat()
        _audit(case, pharmacist_display_name(actor), "REVIEW_OPENED", "")
    view = _view(cid, pharmacist=True)
    view["reviewer"] = pharmacist_display_name(actor)
    view["review_status"] = _review_status(case)
    view["conversation"] = case["review"].get("messages", [])
    return view


class Decision(BaseModel):
    note: str = ""
    rescue_id: str | None = None


# Mount specific pharmacist-authority routes before the generic decision route.
app.include_router(override_router)


@app.post("/api/review/{token}/message")
def pharmacist_message(
    token: str,
    body: CaseMessageIn,
    actor: dict = Depends(require_verified_pharmacist),
):
    cid, case = _case_for_token(token)
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])
    if not case["review"].get("opened_at"):
        case["review"]["opened_at"] = datetime.now(timezone.utc).isoformat()
    text = _message_text(body)
    message = {
        "id": secrets.token_urlsafe(6),
        "sent_at": datetime.now(timezone.utc).isoformat(),
        "sender_role": "PHARMACIST",
        "sender_name": pharmacist_display_name(actor),
        "text": text,
    }
    case["review"].setdefault("messages", []).append(message)
    _audit(case, pharmacist_display_name(actor), "PHARMACIST_MESSAGE", message["text"])
    return _conversation(case)


@app.post("/api/review/{token}/{decision}")
def decide(
    token: str,
    decision: str,
    body: Decision = Decision(),
    actor: dict = Depends(require_verified_pharmacist),
):
    if decision not in ("approve", "revise", "reject", "select-rescue"):
        raise HTTPException(400, "unknown decision")
    cid, c = _case_for_token(token)
    enforce_demo_scope(actor, demo_mode=c["demo_mode"])

    if decision == "select-rescue":
        # GATE: only IDs in the pre-approved rescue database. Nothing generated.
        if body.rescue_id not in RESCUES:
            raise HTTPException(422, "rescue option is not in the approved database")

        profiles = [p for p in _case_profiles(c) if p.id != "demo_tds_oral"]
        profiles.append(PROFILES[body.rescue_id])
        w = build_window(c["window"]["iftar"], c["window"]["suhoor_end"])
        c["result"] = solve(profiles, w, demo_mode=c["demo_mode"])
        c["medication_ids"] = [profile.id for profile in profiles]
        c["profiles"] = {profile.id: profile for profile in profiles}
        c["status"] = "REVISED"
        _audit(c, pharmacist_display_name(actor), "RESCUE_SELECTED", body.rescue_id)
        return _view(cid, pharmacist=True)

    note = body.note.strip()
    if decision == "approve" and not c["result"].feasible:
        raise HTTPException(
            422,
            "This plan has no constraint-satisfying timetable and cannot be approved. "
            "Request a prescription review or record that no fasting timetable was agreed.",
        )
    if decision in {"revise", "reject"} and len(note) < 3:
        raise HTTPException(422, "A short patient-facing note is required for this decision")

    c["status"] = {"approve": "APPROVED",
                   "revise": "REVISED",
                   "reject": "REJECTED"}[decision]
    if c["status"] == "APPROVED":
        from core.override import provenance

        c["review"]["override_provenance"] = provenance([], None)
    c["review"]["decided_at"] = datetime.now(timezone.utc).isoformat()
    c["review"]["decision_note"] = note or None
    c["review"]["reviewer_user_id"] = actor["id"]
    c["review"]["reviewer"] = pharmacist_display_name(actor)
    TOKENS.pop(hashlib.sha256(token.encode()).hexdigest(), None)   # single use
    _audit(c, pharmacist_display_name(actor), c["status"], note)
    view = _view(cid, pharmacist=True)
    view["reviewer"] = pharmacist_display_name(actor)
    view["review_status"] = _review_status(c)
    view["conversation"] = c["review"].get("messages", [])
    return view


@app.post("/api/case/{cid}/reminders")
def reminders(cid: str):
    """GATE: reminders require approval. This is the most important gate here."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    c = CASES[cid]

    approvable = {
        "APPROVED",
        "APPROVED_WITH_OVERRIDE",
        "PHARMACIST_PRESCRIBED",
        "CALENDAR_REMINDERS_CREATED",
    }
    if c["status"] not in approvable:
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
    return [
        {
            "id": p.id,
            "name_en": p.name_en,
            "name_ar": p.name_ar,
            "status": p.status.value,
            "solver_eligible": p.solver_eligible,
            "regimen_source": "PRESCRIBER_AUTHORISED_INPUT",
            "provenance_note": p.provenance_note,
            "source_document": p.source_document,
            "source_section": p.source_section,
            "rule_version": p.rule_version,
            "source_reviewed_by": p.source_reviewed_by,
            "source_reviewed_at": p.source_reviewed_at,
            "source_review_note": p.source_review_note,
            "verified_by": p.verified_by,
            "verified_at": p.verified_at,
        }
        for p in PROFILES.values()
    ]


# =====================================================================
#  ADHAN ENGINE — calibrate once, compute every day
# =====================================================================
#
# The user does NOT log prayer times. They calibrate ONCE (city + method +
# offsets to match their local mosque) and every day of the fast is derived.
#
# The window MOVES daily, so feasibility MOVES daily. See /api/month.

from datetime import date as _Date  # noqa: E402

from core.adhan import (  # noqa: E402
    CITIES,
    METHODS as ADHAN_METHODS,
    Calibration,
    WindowImplausible,
    day_window,
    drift,
)
from core.month import solve_month  # noqa: E402


class CalibrationIn(BaseModel):
    city: str = "Riyadh"
    method: str = "UmmAlQura"
    fajr_offset_min: int = 0        # nudge to match the user's actual mosque
    maghrib_offset_min: int = 0
    lat: float | None = None        # for a city not in the bundled list
    lon: float | None = None
    tz: str | None = None

    def to_cal(self) -> Calibration:
        return Calibration(
            city=self.city, method=self.method,
            fajr_offset_min=self.fajr_offset_min,
            maghrib_offset_min=self.maghrib_offset_min,
            lat=self.lat, lon=self.lon, tz=self.tz,
        )


@app.get("/api/adhan/cities")
def adhan_cities():
    """Bundled cities. No geocoding API needed."""
    return [
        {"city": c, "lat": lat, "lon": lon, "tz": tz, "default_method": m}
        for c, (lat, lon, tz, m) in sorted(CITIES.items())
    ]


@app.get("/api/adhan/methods")
def adhan_methods():
    """
    Calculation methods differ on the solar angle defining Fajr (MWL 18 deg,
    Umm al-Qura 18.5, ISNA 15, Egyptian 19.5). Same city, same day, up to
    ~20 min apart. For an adhan app that is a rounding error. For HILAL it is
    a medication constraint that moves. So the user picks.
    """
    return sorted(ADHAN_METHODS)


class DayIn(CalibrationIn):
    date: _Date


@app.post("/api/adhan/day")
def adhan_day(body: DayIn):
    """One day's eating window, computed offline."""
    try:
        dw = day_window(body.to_cal(), body.date)
    except (KeyError, WindowImplausible) as e:
        raise HTTPException(422, str(e))
    return {
        "date": dw.date.isoformat(),
        "fajr": dw.fajr,
        "maghrib": dw.maghrib,
        "window": dw.window.as_dict(),
    }


class MonthIn(CalibrationIn):
    start_date: _Date
    days: int = 30
    medication_ids: list[str] = Field(default_factory=list)
    prescription_rules: list[PrescriptionRuleIn] = Field(
        default_factory=list, max_length=20
    )
    demo_mode: bool = True


@app.post("/api/month")
def month(body: MonthIn):
    """
    THE FEATURE.

    Solve the regimen for EVERY DAY of the fast. The eating window shrinks as
    the month progresses, so a regimen that fits on day 1 can be provably
    impossible by day 15. HILAL names the day BEFORE the fast begins.
    """
    cal = body.to_cal()

    try:
        profs = resolve_profiles(
            body.medication_ids, body.prescription_rules, PROFILES
        )
        d = drift(cal, body.start_date, body.days)
        m = solve_month(profs, cal, body.start_date, body.days,
                        demo_mode=body.demo_mode)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except (ValueError, WindowImplausible) as e:
        raise HTTPException(422, str(e))
    except UnverifiedProfileError as e:
        raise HTTPException(422, str(e))          # THE GATE still applies

    fail = m.first_failure
    referral_recommended = any(
        dr.result.referral_recommended for dr in m.days
    )
    fit_status = (
        "IMPOSSIBLE"
        if fail is not None
        else "TIGHT"
        if referral_recommended
        else "FITS"
    )
    return {
        "calibration": {
            "city": cal.city, "method": cal.method,
            "fajr_offset_min": cal.fajr_offset_min,
            "maghrib_offset_min": cal.maghrib_offset_min,
        },
        "drift": {
            "first_window_min": d["first"].window.eating_window_min,
            "last_window_min": d["last"].window.eating_window_min,
            "shrinks_by_min": d["shrinks_by_min"],
            "shortest_day": d["shortest"].date.isoformat(),
        },
        "all_feasible": m.all_feasible,
        "all_infeasible": m.all_infeasible,
        "fit_status": fit_status,
        "first_failure_day": fail.day_index if fail else None,
        "first_failure_date": fail.day.date.isoformat() if fail else None,
        "first_failure_proof": fail.result.proof if fail else None,
        "summary": m.summary(),
        "days": [
            {
                "day": dr.day_index,
                "date": dr.day.date.isoformat(),
                "fajr": dr.day.fajr,
                "maghrib": dr.day.maghrib,
                "eating_window_min": dr.day.window.eating_window_min,
                "fast_duration_min": dr.day.window.fast_duration_min,
                "feasible": dr.feasible,
                # NEVER release actionable times from here. Approval gate holds.
                "escalations": dr.result.escalations,
            }
            for dr in m.days
        ],
        "notice": (
            "Per-day feasibility forecast for the prescriber-authorised "
            "regimen. Always confirm timing changes with your pharmacist."
        ),
        "advisory": "Always confirm timing changes with your pharmacist.",
        "constraint_sources": [
            {
                "profile_id": profile.id,
                "medicine": profile.name_en,
                "status": profile.status.value,
                "provenance_note": profile.provenance_note,
            }
            for profile in profs
        ],
        "referral_recommended": referral_recommended,
    }


# offline adhan engine: calibration, drift, month-wide solve
app.include_router(auth_router)
app.include_router(calendar_router)
app.include_router(evidence_router)
app.include_router(prescan_router)
app.include_router(medicine_router)
app.include_router(intelligence_router)
app.include_router(pharmacy_router)
app.include_router(outreach_router)
