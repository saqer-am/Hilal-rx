"""Identity, session, role, and pharmacist verification endpoints."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Annotated, Callable

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from core.auth import AuthStore, pharmacist_is_verified


AUTH_DB_PATH = os.getenv(
    "HILAL_AUTH_DB", str(Path(__file__).resolve().parent.parent / "data" / "hilal_auth.sqlite3")
)
AUTH = AuthStore(AUTH_DB_PATH)
bearer = HTTPBearer(auto_error=False)
router = APIRouter(prefix="/api", tags=["identity"])


class RegisterIn(BaseModel):
    email: str
    password: str = Field(min_length=10, max_length=128)
    role: str = "PATIENT"
    legal_name: str = Field(default="", max_length=120)


class LoginIn(BaseModel):
    email: str
    password: str


class DemoSessionIn(BaseModel):
    role: str = "PATIENT"


class VerificationIn(BaseModel):
    legal_name: str = Field(min_length=2, max_length=120)
    jurisdiction: str
    registration_number: str = Field(min_length=3, max_length=40)
    workplace_email: str
    organisation_id: str = Field(min_length=2, max_length=80)


class VerificationDecisionIn(BaseModel):
    approved: bool
    legal_name_match: bool
    profession_match: bool
    registration_active: bool
    workplace_email_checked: bool
    prescribing_authority: bool = False
    evidence_note: str = Field(min_length=3, max_length=500)
    validity_days: int = Field(default=365, ge=1, le=730)


def demo_auth_enabled() -> bool:
    return os.getenv("HILAL_ENABLE_DEMO_AUTH", "1").strip() == "1"


def _session_response(user: dict, *, hours: int = 12) -> dict:
    token, expires_at = AUTH.create_session(user["id"], hours=hours)
    return {"access_token": token, "token_type": "bearer", "expires_at": expires_at, "user": user}


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> dict:
    if not credentials or credentials.scheme.casefold() != "bearer":
        raise HTTPException(401, "authentication required", headers={"WWW-Authenticate": "Bearer"})
    user = AUTH.user_for_token(credentials.credentials)
    if not user:
        raise HTTPException(401, "invalid or expired session", headers={"WWW-Authenticate": "Bearer"})
    return user


def require_role(*roles: str) -> Callable:
    allowed = {role.upper() for role in roles}

    def dependency(user: Annotated[dict, Depends(current_user)]) -> dict:
        if user["role"] not in allowed:
            raise HTTPException(403, "this account does not have access to that portal")
        return user

    return dependency


def require_verified_pharmacist(
    user: Annotated[dict, Depends(current_user)],
) -> dict:
    if user["role"] != "PHARMACIST":
        raise HTTPException(403, "a pharmacist account is required")
    if not pharmacist_is_verified(user):
        raise HTTPException(403, "active pharmacist verification is required")
    return user


def pharmacist_display_name(user: dict) -> str:
    return user.get("legal_name") or user["email"]


def enforce_demo_scope(user: dict, *, demo_mode: bool) -> None:
    if user.get("demo_account") and not demo_mode:
        raise HTTPException(403, "demonstration identities may act only on demonstration cases")


@router.post("/auth/register")
def register(body: RegisterIn):
    try:
        user = AUTH.create_user(
            email=body.email,
            password=body.password,
            role=body.role,
            legal_name=body.legal_name,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return _session_response(user)


@router.post("/auth/login")
def login(body: LoginIn):
    user = AUTH.authenticate(body.email, body.password)
    if not user:
        raise HTTPException(401, "incorrect email or password")
    return _session_response(user)


@router.post("/auth/demo-session")
def demo_session(body: DemoSessionIn):
    if not demo_auth_enabled():
        raise HTTPException(404, "demo authentication is disabled")
    try:
        user = AUTH.ensure_demo_user(body.role)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    response = _session_response(user, hours=8)
    response["notice"] = "Synthetic account for demonstration only; no regulator identity is claimed."
    return response


@router.get("/auth/capabilities")
def auth_capabilities():
    return {
        "demo_auth_enabled": demo_auth_enabled(),
        "patient_account_optional": True,
        "pharmacist_verification_required": True,
    }


@router.get("/auth/me")
def me(user: Annotated[dict, Depends(current_user)]):
    return user


@router.post("/auth/logout")
def logout(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    if credentials:
        AUTH.revoke_session(credentials.credentials)
    return {"status": "SIGNED_OUT"}


@router.post("/pharmacist/verification/apply")
def apply_for_verification(
    body: VerificationIn,
    user: Annotated[dict, Depends(require_role("PHARMACIST"))],
):
    try:
        updated = AUTH.apply_for_pharmacist_verification(
            user["id"],
            legal_name=body.legal_name,
            jurisdiction=body.jurisdiction,
            registration_number=body.registration_number,
            workplace_email=body.workplace_email,
            organisation_id=body.organisation_id,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {
        "user": updated,
        "notice": (
            "Submitted for a manual regulator-register and workplace-email check. "
            "No uploaded identity document is retained."
        ),
    }


@router.get("/pharmacist/verification")
def verification_status(user: Annotated[dict, Depends(require_role("PHARMACIST"))]):
    return AUTH.get_user(user["id"])["pharmacist_verification"]


@router.get("/admin/pharmacists/pending")
def pending_pharmacists(
    _: Annotated[dict, Depends(require_role("CLINIC_ADMIN"))],
):
    return {"applications": AUTH.pending_pharmacists()}


@router.post("/admin/pharmacists/{user_id}/decision")
def decide_verification(
    user_id: str,
    body: VerificationDecisionIn,
    admin: Annotated[dict, Depends(require_role("CLINIC_ADMIN"))],
):
    try:
        user = AUTH.decide_pharmacist_verification(
            user_id,
            admin_user_id=admin["id"],
            approved=body.approved,
            legal_name_match=body.legal_name_match,
            profession_match=body.profession_match,
            registration_active=body.registration_active,
            workplace_email_checked=body.workplace_email_checked,
            prescribing_authority=body.prescribing_authority,
            evidence_note=body.evidence_note,
            validity_days=body.validity_days,
        )
    except (KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"user": user}


@router.get("/pharmacist/dashboard")
def pharmacist_dashboard(user: Annotated[dict, Depends(require_verified_pharmacist)]):
    from api import main as main_api

    queue = []
    for case in main_api.CASES.values():
        if user.get("demo_account") and not case.get("demo_mode"):
            continue
        review = case.get("review", {})
        if review.get("queue_id") != user.get("organisation_id"):
            continue
        if case["status"] != "PHARMACIST_REVIEW_REQUIRED":
            continue
        patient_status = main_api._review_status(case)
        if patient_status["state"] == "EXPIRED":
            continue
        review_token = review.get("review_token")
        if not review_token:
            continue
        result = case["result"]
        queue.append(
            {
                "case_id": case["case_id"],
                "case_label": case.get("case_label"),
                "demo_story": case.get("demo_story"),
                "status": patient_status["state"],
                "status_label": patient_status["label"],
                "fit_status": result.fit_status,
                "referral_recommended": result.referral_recommended,
                "review_url": f"/review/{review_token}",
                "referred_at": review.get("referred_at"),
                "opened_at": review.get("opened_at"),
                "expires_at": review.get("expires_at"),
                "medication_count": len(case["medication_ids"]),
                "message_count": len(review.get("messages", [])),
                "similar_case_count": len(
                    main_api._similar_case_matches(
                        case,
                        queue_id=review.get("queue_id"),
                        limit=3,
                    )
                ),
            }
        )
    queue.sort(key=lambda item: (item["fit_status"] != "IMPOSSIBLE", item["case_id"]))
    return {
        "pharmacist": user,
        "queue": queue,
        "counts": {
            "review_required": len(queue),
            "impossible": sum(item["fit_status"] == "IMPOSSIBLE" for item in queue),
            "tight": sum(item["fit_status"] == "TIGHT" for item in queue),
            "case_memory": sum(
                case.get("review", {}).get("queue_id") == user.get("organisation_id")
                and case.get("status") in main_api._HISTORICAL_OUTCOMES
                for case in main_api.CASES.values()
            ),
        },
        "authority_rule": (
            "The review token grants case access. This verified account grants authority to act."
        ),
    }
