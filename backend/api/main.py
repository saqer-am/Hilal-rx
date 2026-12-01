"""
HILAL Rx - api/main.py

FastAPI service.  uvicorn api.main:app --reload --host 0.0.0.0 --port 8000

THE GATES ARE HERE, SERVER-SIDE. Not in the UI.
Hiding a button in the UI is not a gate. If the endpoint would honour the
call, the gate does not exist.

State machine:
    DRAFT -> SOLVER_COMPLETE -> PHARMACIST_REVIEW_REQUIRED
          -> APPROVED / REVISED / REJECTED -> CALENDAR_REMINDERS_CREATED
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import secrets
import sys
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from ortools.sat.python import cp_model
from pydantic import BaseModel, Field
from starlette.datastructures import Headers, MutableHeaders

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.automation import dispatch_webhook, public_app_url, webhook_configured
from core.case_store import CaseStore
from core.profiles import UnverifiedProfileError, load_profiles
from core.solve import solve
from core.window import build_window
from api.prescription_support import PrescriptionRuleIn, resolve_profiles

API_VERSION = "2.0.0"
REQUEST_LOGGER = logging.getLogger("hilal.api")
_RATE_LIMIT_PREFIXES = ("/api/auth/", "/api/pharmacy-outreach/")
_RATE_LIMIT_LOCK = threading.Lock()
_RATE_LIMIT_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def reset_rate_limiter() -> None:
    """Clear sliding-window rate-limit state (used in tests)."""
    with _RATE_LIMIT_LOCK:
        _RATE_LIMIT_BUCKETS.clear()


def _cors_origins_from_env() -> list[str]:
    raw = os.getenv("HILAL_CORS_ORIGINS", "*").strip()
    if not raw or raw == "*":
        return ["*"]
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    return origins or ["*"]


class DynamicCORSMiddleware:
    """CORSMiddleware wrapper whose allowlist reads HILAL_CORS_ORIGINS."""

    def __init__(self, asgi_app):
        self.app = asgi_app
        self._cached_raw: str | None = None
        self._cors: CORSMiddleware | None = None

    def _get_cors(self) -> CORSMiddleware:
        raw = os.getenv("HILAL_CORS_ORIGINS", "*").strip() or "*"
        if raw != self._cached_raw or self._cors is None:
            self._cors = CORSMiddleware(
                self.app,
                allow_origins=_cors_origins_from_env(),
                allow_methods=["*"],
                allow_headers=["*"],
                allow_credentials=False,
            )
            self._cached_raw = raw
        return self._cors

    async def __call__(self, scope, receive, send):
        await self._get_cors()(scope, receive, send)


class SlidingWindowRateLimitMiddleware:
    """Per-IP 60-second sliding-window limiter on auth and outreach routes."""

    def __init__(self, asgi_app):
        self.app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        bucket_prefix = next(
            (prefix for prefix in _RATE_LIMIT_PREFIXES if path.startswith(prefix)),
            None,
        )
        if bucket_prefix is None:
            await self.app(scope, receive, send)
            return

        try:
            limit = int(os.getenv("HILAL_RATE_LIMIT_PER_MIN", "120"))
        except ValueError:
            limit = 120

        if limit <= 0:
            await self.app(scope, receive, send)
            return

        client = scope.get("client")
        client_host = client[0] if client else "unknown"
        key = (client_host, bucket_prefix)
        now = time.monotonic()
        cutoff = now - 60.0

        with _RATE_LIMIT_LOCK:
            window = _RATE_LIMIT_BUCKETS[key]
            while window and window[0] <= cutoff:
                window.popleft()
            if len(window) >= limit:
                retry_after = max(1, int(60 - (now - window[0])) + 1)
                response = JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Try again shortly."},
                    headers={"Retry-After": str(retry_after)},
                )
                await response(scope, receive, send)
                return
            window.append(now)

        await self.app(scope, receive, send)


class RequestIdLoggingMiddleware:
    """Propagates/generates X-Request-ID and emits structured JSON request logs."""

    def __init__(self, asgi_app):
        self.app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        incoming = (headers.get("x-request-id") or "").strip()
        sanitized = "".join(ch for ch in incoming if 32 <= ord(ch) <= 126)[:128]
        request_id = sanitized or secrets.token_hex(12)
        scope.setdefault("state", {})["request_id"] = request_id

        started = time.perf_counter()
        status_code = 500

        async def send_wrapper(message):
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message.get("status", 500))
                mutable_headers = MutableHeaders(scope=message)
                mutable_headers["X-Request-ID"] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000.0, 2)
            REQUEST_LOGGER.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "request_id": request_id,
                        "method": scope.get("method", ""),
                        "path": scope.get("path", ""),
                        "status_code": status_code,
                        "duration_ms": duration_ms,
                    },
                    ensure_ascii=True,
                )
            )


app = FastAPI(title="HILAL Rx", version=API_VERSION)

# Outermost runs first: RequestIdLogging -> DynamicCORS -> SlidingWindowRateLimit.
app.add_middleware(SlidingWindowRateLimitMiddleware)
app.add_middleware(DynamicCORSMiddleware)
app.add_middleware(RequestIdLoggingMiddleware)


@app.get("/")
def root():
    return {
        "app": "HILAL Rx",
        "version": API_VERSION,
        "status": "ok",
        "docs": "/docs",
        "endpoints": [
            "/api/healthz", "/api/readyz",
            "/api/profiles", "/api/cities", "/api/methods",
            "/api/case", "/api/month/solve", "/api/relaxable",
            "/api/schedule/sensitivity", "/api/schedule/sensitivity/presets",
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
            "/api/patient/reviews",
            "/api/review/{token}/similar-cases",
            "/api/pharmacies/nearby",
            "/api/pharmacy-outreach/draft",
            "/api/pharmacy-outreach/{handoff_id}/send",
            "/api/automation/status",
            "/api/demo/reset",
        ],
    }


@app.get("/api/healthz")
def healthz():
    """Lightweight liveness probe."""
    return {"status": "ok", "service": "hilal-rx", "version": API_VERSION}


@app.get("/api/readyz")
def readyz():
    """Readiness probe verifying SQLite WAL persistence and CP-SAT solver."""
    started = time.perf_counter()
    checks: dict[str, dict] = {}
    ready = True

    try:
        checks["sqlite_wal"] = CASE_STORE.ping()
    except Exception as exc:  # pragma: no cover - defensive probe error path
        ready = False
        checks["sqlite_wal"] = {"ok": False, "error": str(exc)}

    solver_started = time.perf_counter()
    try:
        probe_model = cp_model.CpModel()
        probe_var = probe_model.NewBoolVar("ready_probe")
        probe_model.Add(probe_var == 1)
        probe_solver = cp_model.CpSolver()
        probe_solver.parameters.max_time_in_seconds = 1.0
        probe_status = probe_solver.Solve(probe_model)
        solver_ms = round((time.perf_counter() - solver_started) * 1000.0, 3)
        solver_ok = probe_status == cp_model.OPTIMAL
        if not solver_ok:
            ready = False
        checks["cpsat_solver"] = {
            "ok": solver_ok,
            "status": "OPTIMAL" if solver_ok else str(probe_status),
            "latency_ms": solver_ms,
        }
    except Exception as exc:  # pragma: no cover - defensive probe error path
        ready = False
        checks["cpsat_solver"] = {"ok": False, "error": str(exc)}

    payload = {
        "status": "ready" if ready else "not_ready",
        "version": API_VERSION,
        "checks": checks,
        "latency_ms": round((time.perf_counter() - started) * 1000.0, 3),
    }
    if not ready:
        return JSONResponse(status_code=503, content=payload)
    return payload

from api.auth_routes import (
    AUTH,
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
CASE_STORE = CaseStore()
CASES: dict[str, dict] = CASE_STORE.load_all()
TOKENS: dict[str, str] = {}       # sha256(token) -> case_id
for _case_id, _stored_case in CASES.items():
    _stored_token = _stored_case.get("review", {}).get("review_token")
    if _stored_token and not _stored_case.get("review", {}).get("decided_at"):
        TOKENS[hashlib.sha256(_stored_token.encode()).hexdigest()] = _case_id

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
    CASE_STORE.save(case)


def _patient_contact(case: dict) -> dict:
    patient_user_id = case.get("review", {}).get("patient_user_id")
    if not patient_user_id:
        return {}
    try:
        patient = AUTH.get_user(patient_user_id)
    except KeyError:
        return {}
    return {
        "user_id": patient["id"],
        "display_name": patient.get("legal_name") or "HILAL patient",
        "email": patient.get("email"),
    }


def _emit_case_event(
    case: dict,
    *,
    event: str,
    payload: dict,
    idempotency_key: str,
) -> dict:
    delivery = dispatch_webhook(
        "HILAL_N8N_EVENTS_WEBHOOK_URL",
        event=event,
        payload=payload,
        demo_mode=bool(case.get("demo_mode")),
        idempotency_key=idempotency_key,
    )
    case.setdefault("automation_events", []).append(
        {
            key: delivery.get(key)
            for key in (
                "event",
                "event_id",
                "idempotency_key",
                "status",
                "provider_status",
                "provider_message_id",
                "delivered_at",
            )
            if delivery.get(key) is not None
        }
    )
    CASE_STORE.save(case)
    return delivery


def _emit_review_completed(case: dict) -> dict:
    review = case["review"]
    return _emit_case_event(
        case,
        event="HILAL_PHARMACIST_REVIEW_COMPLETED",
        idempotency_key=f"decision:{case['case_id']}:{review['decided_at']}",
        payload={
            "case_id": case["case_id"],
            "patient": _patient_contact(case),
            "review": {
                "state": case["status"],
                "reviewer": review["reviewer"],
                "completed_at": review["decided_at"],
                "patient_portal_url": public_app_url("/result"),
            },
            "notification": {
                "subject": f"Your HILAL pharmacy review is ready - {case['case_id']}",
                "summary": (
                    "A pharmacist has completed your fasting-timing review. "
                    "Open HILAL to read the decision securely."
                ),
            },
        },
    )


@app.get("/api/automation/status")
def automation_status():
    return {
        "mode": "NOTIFICATION_ONLY",
        "lifecycle_events_configured": webhook_configured(
            "HILAL_N8N_EVENTS_WEBHOOK_URL"
        ),
        "clinic_queue_configured": webhook_configured(
            "HILAL_N8N_CLINIC_WEBHOOK_URL"
        ),
        "external_pharmacy_configured": webhook_configured(
            "HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL"
        ),
        "authority": {
            "can_notify": True,
            "can_approve": False,
            "can_reject": False,
            "can_prescribe": False,
            "can_relax_constraints": False,
            "can_verify_professional": False,
        },
    }


def _delete_case(case_id: str) -> None:
    CASES.pop(case_id, None)
    CASE_STORE.delete(case_id)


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
        # Persisted in the private case store so the assigned queue can reopen
        # after a process restart. Never expose this credential to patient views.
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

    review_path = f"/review/{token}"
    automation = _emit_case_event(
        c,
        event="HILAL_PATIENT_REFERRAL_CREATED",
        idempotency_key=f"referral:{cid}:{referred_at}",
        payload={
            "case_id": cid,
            "pharmacist_queue_id": body.pharmacist_queue_id,
            "patient": {
                "user_id": actor.get("id"),
                "display_name": actor.get("legal_name") or "HILAL patient",
                "email": actor.get("email"),
            },
            "review": {
                "url": public_app_url(review_path),
                "expires_at": expires_at,
            },
            "fit_status": c["result"].fit_status,
            "medicine_names": [profile.name_en for profile in _case_profiles(c)],
            "notification": {
                "subject": f"HILAL Rx review request - {cid}",
                "summary": "A patient has sent a fasting-timing case for pharmacist review.",
            },
        },
    )

    return {
        "case_id": cid,
        "status": "WAITING",
        "review_url": review_path,
        "status_url": f"/api/case/{cid}/review-status",
        "expires_at": expires_at,
        "expires_in_h": 72,
        "automation": automation,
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
        _delete_case(case_id)

    scenario_specs = [
        {
            "id": "patient-handoff",
            "patient_owner": None,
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
            "patient_owner": {
                "id": "demo-patient-yusuf",
                "email": "yusuf@demo.hilal.local",
                "legal_name": "Yusuf",
            },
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
            "patient_owner": {
                "id": "demo-patient-noor",
                "email": "noor@demo.hilal.local",
                "legal_name": "Noor",
            },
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
        patient_actor = actor
        if spec["patient_owner"]:
            patient_actor = {**actor, **spec["patient_owner"]}
        referral = refer(
            case_id,
            ReferIn(patient_message=spec["patient_message"]),
            patient_actor,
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

    # Synthetic, completed reviews give CaseLens a safe demonstration memory.
    # They never appear in the live queue and contain no real patient data.
    history_specs = [
        (
            "Previous meal-linked timing review",
            CaseIn(
                city="Riyadh",
                iftar="17:45",
                suhoor_end="05:10",
                medication_ids=["metformin_500_bd", "gliclazide_mr_od"],
                demo_mode=True,
            ),
            "APPROVED",
            "Timing plan agreed after the pharmacist clarified the patient's meal routine.",
        ),
        (
            "Previous narrow-window review",
            CaseIn(
                city="London",
                iftar="19:05",
                suhoor_end="04:05",
                medication_ids=["demo_tds_oral"],
                demo_mode=True,
            ),
            "REVISED",
            "Returned for treatment-plan review because timing alone could not resolve the fit.",
        ),
        (
            "Previous uncomplicated timing review",
            CaseIn(
                city="Riyadh",
                iftar="17:40",
                suhoor_end="05:15",
                medication_ids=["metformin_500_bd", "atorvastatin_20_od"],
                demo_mode=True,
            ),
            "APPROVED",
            "The recorded prescription fitted without a patient-specific timing change.",
        ),
    ]
    for label, history_body, outcome, summary in history_specs:
        created = create_case(history_body)
        history = CASES[created["case_id"]]
        decided_at = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
        history["case_label"] = label
        history["historical_demo"] = True
        history["status"] = outcome
        history["review"] = {
            "referred_at": decided_at,
            "opened_at": decided_at,
            "expires_at": decided_at,
            "decided_at": decided_at,
            "decision_note": summary,
            "queue_id": "demo-pharmacy",
            "patient_user_id": actor["id"],
            "reviewer": "Dr Rayan Al-Anezi",
            "messages": [],
        }
        _audit(history, "demo-system", "HISTORICAL_REVIEW_SEEDED", outcome)

    return {
        "status": "READY",
        "reset_at": datetime.now(timezone.utc).isoformat(),
        "patient_name": actor.get("legal_name") or "Demo Patient",
        "pharmacist_name": "Dr Rayan Al-Anezi",
        "queue_id": "demo-pharmacy",
        "case_memory_count": len(history_specs),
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
    elif status == "REVIEW_WITHDRAWN":
        state = "WITHDRAWN"
        label = "Request withdrawn"
        message = "You withdrew this pharmacy review request."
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
    messages = case.get("review", {}).get("messages", [])
    pending_message = _pending_patient_message(case)
    active = case.get("status") == "PHARMACIST_REVIEW_REQUIRED"
    pharmacist_replied = any(
        message.get("sender_role") == "PHARMACIST" for message in messages
    )
    return {
        "case_id": case["case_id"],
        "messages": messages,
        "status": _review_status(case),
        "permissions": {
            "can_send": active and pending_message is None,
            "can_edit": active and pending_message is not None,
            "can_delete": active and pending_message is not None,
            "can_withdraw": active and not pharmacist_replied,
            "editable_message_id": (
                pending_message.get("id") if pending_message is not None else None
            ),
            "waiting_for_pharmacist": active and pending_message is not None,
        },
    }


def _pending_patient_message(case: dict) -> dict | None:
    """Return the one patient message sent since the last pharmacist reply."""
    messages = case.get("review", {}).get("messages", [])
    last_pharmacist_index = -1
    for index, message in enumerate(messages):
        if message.get("sender_role") == "PHARMACIST":
            last_pharmacist_index = index
    patient_messages = [
        message
        for message in messages[last_pharmacist_index + 1 :]
        if message.get("sender_role") == "PATIENT"
    ]
    return patient_messages[-1] if patient_messages else None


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
    if case.get("status") != "PHARMACIST_REVIEW_REQUIRED":
        raise HTTPException(409, "this review is complete and cannot receive new messages")
    if _pending_patient_message(case) is not None:
        raise HTTPException(
            409,
            "You already have one message waiting. Edit it or wait for the pharmacist to reply.",
        )
    text = _message_text(body)
    message = {
        "id": secrets.token_urlsafe(6),
        "sent_at": datetime.now(timezone.utc).isoformat(),
        "sender_role": "PATIENT",
        "sender_name": actor.get("legal_name") or "Patient",
        "text": text,
    }
    case["review"].setdefault("messages", []).append(message)
    _audit(case, actor.get("email", actor["id"]), "PATIENT_MESSAGE", message["id"])
    return _conversation(case)


@app.put("/api/case/{cid}/conversation/{message_id}")
def edit_patient_message(
    cid: str,
    message_id: str,
    body: CaseMessageIn,
    actor: dict = Depends(current_user),
):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    pending = _pending_patient_message(case)
    if (
        case.get("status") != "PHARMACIST_REVIEW_REQUIRED"
        or pending is None
        or pending.get("id") != message_id
    ):
        raise HTTPException(409, "only the unanswered patient message can be edited")
    pending["text"] = _message_text(body)
    pending["edited_at"] = datetime.now(timezone.utc).isoformat()
    _audit(case, actor.get("email", actor["id"]), "PATIENT_MESSAGE_EDITED", message_id)
    return _conversation(case)


@app.delete("/api/case/{cid}/conversation/{message_id}")
def delete_patient_message(
    cid: str,
    message_id: str,
    actor: dict = Depends(current_user),
):
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    pending = _pending_patient_message(case)
    if (
        case.get("status") != "PHARMACIST_REVIEW_REQUIRED"
        or pending is None
        or pending.get("id") != message_id
    ):
        raise HTTPException(409, "only the unanswered patient message can be deleted")
    case["review"]["messages"] = [
        message
        for message in case["review"].get("messages", [])
        if message.get("id") != message_id
    ]
    _audit(case, actor.get("email", actor["id"]), "PATIENT_MESSAGE_DELETED", message_id)
    return _conversation(case)


@app.delete("/api/patient/reviews/{cid}")
def withdraw_patient_review(cid: str, actor: dict = Depends(current_user)):
    """Withdraw an unanswered referral without destroying its audit record."""
    if cid not in CASES:
        raise HTTPException(404, "no such case")
    case = CASES[cid]
    _require_patient_case(case, actor)
    if case.get("status") != "PHARMACIST_REVIEW_REQUIRED":
        raise HTTPException(409, "only an active review request can be withdrawn")
    if any(
        message.get("sender_role") == "PHARMACIST"
        for message in case.get("review", {}).get("messages", [])
    ):
        raise HTTPException(
            409,
            "The pharmacist has replied. Keep the case open so the clinical conversation remains complete.",
        )

    review = case["review"]
    review_token = review.get("review_token")
    if review_token:
        TOKENS.pop(hashlib.sha256(review_token.encode()).hexdigest(), None)
    withdrawn_at = datetime.now(timezone.utc).isoformat()
    review["review_token"] = None
    review["withdrawn_at"] = withdrawn_at
    review["withdrawn_by_user_id"] = actor["id"]
    case["status"] = "REVIEW_WITHDRAWN"
    _audit(
        case,
        actor.get("email", actor["id"]),
        "REVIEW_WITHDRAWN",
        "patient withdrew the unanswered pharmacy review request",
    )
    return {
        "case_id": cid,
        "status": "WITHDRAWN",
        "deleted": True,
        "withdrawn_at": withdrawn_at,
    }


@app.get("/api/patient/reviews")
def patient_reviews(actor: dict = Depends(current_user)):
    if actor.get("role") != "PATIENT":
        raise HTTPException(403, "patient account required")
    reviews = []
    for case in CASES.values():
        review = case.get("review", {})
        if review.get("patient_user_id") != actor.get("id"):
            continue
        if case.get("historical_demo"):
            continue
        if case.get("status") == "REVIEW_WITHDRAWN":
            continue
        status = _review_status(case)
        profiles = _case_profiles(case)
        reviews.append(
            {
                "case_id": case["case_id"],
                "case_label": case.get("case_label"),
                "fit_status": case["result"].fit_status,
                "medicines": [profile.name_en for profile in profiles],
                "referred_at": review.get("referred_at"),
                "updated_at": (
                    case.get("audit", [{}])[-1].get("ts") if case.get("audit") else None
                ),
                "status": status,
                "conversation": _conversation(case),
            }
        )
    reviews.sort(key=lambda item: item.get("updated_at") or "", reverse=True)
    return {
        "reviews": reviews,
        "counts": {
            "total": len(reviews),
            "under_review": sum(
                item["status"]["state"] in {"WAITING", "OPENED"} for item in reviews
            ),
            "completed": sum(
                item["status"]["state"]
                in {"APPROVED", "CHANGES_REQUESTED", "NOT_AGREED"}
                for item in reviews
            ),
        },
    }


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


_HISTORICAL_OUTCOMES = {
    "APPROVED": "Timing plan agreed",
    "APPROVED_WITH_OVERRIDE": "Agreed with a documented patient-specific change",
    "PHARMACIST_PRESCRIBED": "Pharmacist-recorded timing plan",
    "CALENDAR_REMINDERS_CREATED": "Timing plan agreed and reminders released",
    "REVISED": "Returned for prescription or treatment-plan review",
    "REJECTED": "No fasting timetable agreed",
}


def _constraint_families(case: dict) -> set[str]:
    families: set[str] = set()
    for item in case["result"].blocking_constraints:
        if isinstance(item, dict):
            text = str(item.get("type") or item.get("describe") or "")
        else:
            text = str(item)
        family = text.split("::", 1)[0].strip()
        if family:
            families.add(family)
    return families


def _similar_case_matches(case: dict, *, queue_id: str, limit: int = 3) -> list[dict]:
    current_ids = set(case.get("medication_ids", []))
    current_constraints = _constraint_families(case)
    current_window = int(case.get("window", {}).get("eating_window_min", 0))
    candidates: list[dict] = []

    for previous in CASES.values():
        if previous["case_id"] == case["case_id"]:
            continue
        if previous.get("review", {}).get("queue_id") != queue_id:
            continue
        if previous.get("status") not in _HISTORICAL_OUTCOMES:
            continue
        if bool(previous.get("demo_mode")) != bool(case.get("demo_mode")):
            continue

        previous_ids = set(previous.get("medication_ids", []))
        union = current_ids | previous_ids
        medicine_overlap = len(current_ids & previous_ids) / len(union) if union else 0.0
        previous_constraints = _constraint_families(previous)
        constraint_union = current_constraints | previous_constraints
        constraint_overlap = (
            len(current_constraints & previous_constraints) / len(constraint_union)
            if constraint_union
            else 1.0
        )
        same_fit = previous["result"].fit_status == case["result"].fit_status
        previous_window = int(previous.get("window", {}).get("eating_window_min", 0))
        window_difference = abs(current_window - previous_window)
        window_similarity = max(0.0, 1.0 - window_difference / 240)
        score = round(
            medicine_overlap * 50
            + constraint_overlap * 20
            + (20 if same_fit else 0)
            + window_similarity * 10
        )
        if score < 15:
            continue

        shared_ids = current_ids & previous_ids
        shared_names = [
            profile.name_en
            for profile in _case_profiles(previous)
            if profile.id in shared_ids
        ]
        shared_factors = []
        if shared_names:
            shared_factors.append("Same medicine: " + ", ".join(shared_names))
        if same_fit:
            shared_factors.append(f"Same arithmetic outcome: {case['result'].fit_status}")
        if current_constraints & previous_constraints:
            shared_factors.append(
                "Same binding rule: "
                + ", ".join(sorted(current_constraints & previous_constraints))
            )
        if window_difference <= 30:
            shared_factors.append(
                f"Eating windows are within {window_difference} minute(s)"
            )

        candidates.append(
            {
                "case_id": previous["case_id"],
                "case_label": previous.get("case_label") or "Previous reviewed case",
                "similarity_score": score,
                "shared_factors": shared_factors,
                "fit_status": previous["result"].fit_status,
                "recorded_outcome": _HISTORICAL_OUTCOMES[previous["status"]],
                "decided_at": previous.get("review", {}).get("decided_at"),
                "medicine_count": len(previous_ids),
            }
        )

    candidates.sort(key=lambda item: (-item["similarity_score"], item["case_id"]))
    return candidates[: max(1, min(limit, 5))]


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


@app.get("/api/review/{token}/similar-cases")
def similar_reviewed_cases(
    token: str,
    limit: int = 3,
    actor: dict = Depends(require_verified_pharmacist),
):
    _, case = _case_for_token(token)
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])
    queue_id = case.get("review", {}).get("queue_id") or actor.get("organisation_id")
    matches = _similar_case_matches(case, queue_id=queue_id, limit=limit)
    return {
        "mode": "EVIDENCE_BOUNDED_CASE_RETRIEVAL",
        "case_id": case["case_id"],
        "matches": matches,
        "assistant_summary": (
            f"{len(matches)} similar completed review(s) found in this pharmacy's case memory."
            if matches
            else "No sufficiently similar completed reviews were found in this pharmacy's case memory."
        ),
        "notice": (
            "Previous outcomes are context only. HILAL never copies a past decision, "
            "changes a prescription, or recommends a clinical action. The pharmacist "
            "must assess this case independently."
        ),
    }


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
    automation = _emit_review_completed(c)
    view = _view(cid, pharmacist=True)
    view["reviewer"] = pharmacist_display_name(actor)
    view["review_status"] = _review_status(c)
    view["conversation"] = c["review"].get("messages", [])
    view["automation"] = automation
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
    events = [
        {"time": d.wall, "title": d.name_en} for d in c["result"].schedule
    ]
    already_delivered = next(
        (
            item
            for item in reversed(c.get("automation_events", []))
            if item.get("idempotency_key") == f"reminders:{cid}"
            and item.get("status") == "DELIVERED"
        ),
        None,
    )
    automation = already_delivered or _emit_case_event(
        c,
        event="HILAL_REVIEWED_REMINDERS_READY",
        idempotency_key=f"reminders:{cid}",
        payload={
            "case_id": cid,
            "patient": _patient_contact(c),
            "events": events,
            "notification": {
                "subject": f"Your reviewed HILAL reminders are ready - {cid}",
                "summary": "Your pharmacist-reviewed timing reminders are ready in HILAL.",
            },
        },
    )
    return {
        "status": c["status"],
        "events": events,
        "automation": automation,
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
