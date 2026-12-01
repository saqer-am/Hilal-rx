"""Patient-controlled pharmacy outreach for pharmacies outside HILAL."""

from __future__ import annotations

import os
import re
import secrets
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from api.auth_routes import current_user, enforce_demo_scope
from api.prescription_support import PrescriptionRuleIn
from core.automation import dispatch_webhook, webhook_configured


router = APIRouter(prefix="/api/pharmacy-outreach", tags=["pharmacy outreach"])


class PharmacyOutreachIn(BaseModel):
    city: str = "Riyadh"
    iftar: str = "18:12"
    suhoor_end: str = "05:04"
    medication_ids: list[str] = Field(default_factory=list, max_length=20)
    prescription_rules: list[PrescriptionRuleIn] = Field(default_factory=list, max_length=20)
    demo_mode: bool = True
    pharmacy_name: str = Field(min_length=2, max_length=120)
    pharmacy_email: str = Field(min_length=5, max_length=254)
    callback_detail: str = Field(default="", max_length=200)
    patient_note: str = Field(default="", max_length=500)
    consent_to_share: bool = False

    @field_validator("pharmacy_email")
    @classmethod
    def validate_pharmacy_email(cls, value: str) -> str:
        email = value.strip().casefold()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
            raise ValueError("enter a valid pharmacy email address")
        return email

    @field_validator("pharmacy_name", "callback_detail", "patient_note")
    @classmethod
    def trim_text(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def require_medicine(self):
        if not self.medication_ids and not self.prescription_rules:
            raise ValueError("add at least one medicine timing rule")
        return self


class PharmacyOutreachSendIn(BaseModel):
    confirm_send: bool = False


def _format_minutes(total: int) -> str:
    hours, minutes = divmod(total, 60)
    return f"{hours} h {minutes:02d} min"


def _plain_result(case_view: dict) -> tuple[str, list[str]]:
    fit_status = case_view["fit_status"]
    if fit_status == "FITS":
        label = "The recorded regimen fits inside this eating window."
    elif fit_status == "TIGHT":
        label = "The arithmetic fits, but a pharmacist review flag is present."
    else:
        label = "No timetable satisfied all recorded constraints in this eating window."

    schedule_lines: list[str] = []
    if case_view.get("schedule"):
        for dose in case_view["schedule"]:
            schedule_lines.append(
                f"- {dose['name_en']}, dose {dose['index']}: {dose['wall']}"
            )
    return label, schedule_lines


def _email_body(
    *,
    body: PharmacyOutreachIn,
    actor: dict,
    case_view: dict,
    medicine_names: list[str],
) -> str:
    result_line, schedule_lines = _plain_result(case_view)
    window = case_view["window"]
    lines = [
        f"Dear {body.pharmacy_name} pharmacy team,",
        "",
        "I am asking a pharmacist to review how my existing prescription fits around fasting hours.",
        "",
        f"Patient: {actor.get('legal_name') or 'HILAL patient'}",
        f"HILAL case reference: {case_view['case_id']}",
        "",
        "Medicines entered from the existing prescription:",
        *[f"- {name}" for name in medicine_names],
        "",
        "Fasting window assessed:",
        f"- Iftar: {window['iftar']}",
        f"- Suhoor cutoff: {window['suhoor_end']}",
        f"- Eating window: {_format_minutes(window['eating_window_min'])}",
        "",
        "Arithmetic result:",
        f"- {result_line}",
    ]
    if schedule_lines:
        lines.extend(["", "Times calculated for pharmacist review:", *schedule_lines])
    if body.patient_note:
        lines.extend(["", "Patient context:", body.patient_note])
    lines.extend(
        [
            "",
            "Review request:",
            "Please confirm whether these timing arrangements are clinically appropriate for this patient. If not, please advise the patient to contact the appropriate prescriber or pharmacy service.",
            "",
            "Safety boundary:",
            "HILAL evaluated timing only. It did not create a dose, change a prescribed frequency, diagnose, or make a clinical recommendation.",
        ]
    )
    if body.callback_detail:
        lines.extend(["", f"Preferred reply details: {body.callback_detail}"])
    lines.extend(
        [
            "",
            "This message was prepared by the patient using HILAL Rx and must be reviewed before sending.",
        ]
    )
    return "\n".join(lines)


@router.post("/draft")
def draft_pharmacy_outreach(
    body: PharmacyOutreachIn,
    actor: Annotated[dict, Depends(current_user)],
):
    """Create a bounded email draft; no email is sent by this endpoint."""
    if actor.get("role") != "PATIENT":
        raise HTTPException(403, "a patient account is required to prepare this handoff")
    if not body.consent_to_share:
        raise HTTPException(422, "confirm consent before preparing the pharmacy handoff")
    enforce_demo_scope(actor, demo_mode=body.demo_mode)

    # Imported at call time to avoid a circular import while api.main mounts routers.
    from api import main as main_api

    case_view = main_api.create_case(
        main_api.CaseIn(
            city=body.city,
            iftar=body.iftar,
            suhoor_end=body.suhoor_end,
            medication_ids=body.medication_ids,
            prescription_rules=body.prescription_rules,
            demo_mode=body.demo_mode,
        )
    )
    case = main_api.CASES[case_view["case_id"]]
    medicine_names = [profile.name_en for profile in main_api._case_profiles(case)]
    created_at = datetime.now(timezone.utc).isoformat()
    handoff_id = secrets.token_urlsafe(8)
    subject = f"Pharmacist timing review request - HILAL {case_view['case_id']}"
    message = _email_body(
        body=body,
        actor=actor,
        case_view=case_view,
        medicine_names=medicine_names,
    )
    case["pharmacy_outreach"] = {
        "handoff_id": handoff_id,
        "patient_user_id": actor["id"],
        "pharmacy_name": body.pharmacy_name,
        "pharmacy_email": body.pharmacy_email,
        "created_at": created_at,
        "status": "DRAFT_READY",
        "subject": subject,
        "body": message,
    }
    main_api._audit(
        case,
        actor.get("email", actor["id"]),
        "PHARMACY_OUTREACH_DRAFTED",
        f"bounded email draft prepared for {body.pharmacy_name}",
    )

    delivery_configured = bool(
        os.getenv("HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL", "").strip()
    )
    return {
        "status": "DRAFT_READY",
        "handoff_id": handoff_id,
        "case_id": case_view["case_id"],
        "created_at": created_at,
        "recipient": body.pharmacy_email,
        "pharmacy_name": body.pharmacy_name,
        "subject": subject,
        "body": message,
        "fit_status": case_view["fit_status"],
        "compiler": {
            "mode": "BOUNDED_TEMPLATE",
            "generative_ai_used": False,
            "notice": (
                "The draft is assembled only from patient-entered contact details, "
                "recorded medicine names, the fasting window, and solver output."
            ),
        },
        "privacy": {
            "included": [
                "patient display name",
                "recorded medicine names",
                "fasting window",
                "arithmetic result",
                "optional patient-entered context",
            ],
            "omitted": [
                "diagnosis",
                "full medical record",
                "account password",
                "review token",
            ],
        },
        "automation": {
            "n8n_provider_configured": delivery_configured,
            "mode": "PATIENT_CONTROLLED_DRAFT",
            "sent": False,
            "notice": (
                "Review, copy, or open this draft in your email app. "
                "A later n8n workflow may deliver only after explicit patient confirmation."
            ),
        },
        "notice": "No email was sent. Review the draft before choosing how to share it.",
    }


@router.post("/{handoff_id}/send")
def send_pharmacy_outreach(
    handoff_id: str,
    body: PharmacyOutreachSendIn,
    actor: Annotated[dict, Depends(current_user)],
):
    """Send the reviewed draft through n8n after a second patient confirmation."""
    if actor.get("role") != "PATIENT":
        raise HTTPException(403, "a patient account is required to send this handoff")
    if not body.confirm_send:
        raise HTTPException(422, "confirm the final email before sending")

    from api import main as main_api

    case = next(
        (
            item
            for item in main_api.CASES.values()
            if item.get("pharmacy_outreach", {}).get("handoff_id") == handoff_id
        ),
        None,
    )
    if not case:
        raise HTTPException(404, "no such pharmacy handoff")
    outreach = case["pharmacy_outreach"]
    if outreach.get("patient_user_id") != actor.get("id"):
        raise HTTPException(403, "this pharmacy handoff belongs to another patient")
    enforce_demo_scope(actor, demo_mode=case["demo_mode"])

    if outreach.get("status") == "SENT":
        return {
            "status": "SENT",
            "handoff_id": handoff_id,
            "case_id": case["case_id"],
            "recipient": outreach["pharmacy_email"],
            "sent_at": outreach["sent_at"],
            "provider_message_id": outreach.get("provider_message_id"),
            "idempotent": True,
        }
    if not webhook_configured("HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL"):
        raise HTTPException(503, "external pharmacy delivery is not configured")

    delivery = dispatch_webhook(
        "HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL",
        event="HILAL_EXTERNAL_PHARMACY_SEND_CONFIRMED",
        demo_mode=bool(case["demo_mode"]),
        idempotency_key=f"outreach:{handoff_id}",
        payload={
            "handoff_id": handoff_id,
            "case_id": case["case_id"],
            "recipient_email": outreach["pharmacy_email"],
            "pharmacy_name": outreach["pharmacy_name"],
            "subject": outreach["subject"],
            "body": outreach["body"],
            "confirmed_by_patient": True,
            "patient": {
                "user_id": actor["id"],
                "display_name": actor.get("legal_name") or "HILAL patient",
                "email": actor.get("email"),
            },
        },
    )
    if not delivery["delivered"]:
        main_api._audit(
            case,
            actor.get("email", actor["id"]),
            "PHARMACY_OUTREACH_DELIVERY_FAILED",
            f"n8n delivery failed for {outreach['pharmacy_name']}",
        )
        raise HTTPException(502, "the pharmacy email was not delivered; try again")

    sent_at = delivery["delivered_at"]
    outreach.update(
        {
            "status": "SENT",
            "sent_at": sent_at,
            "provider_message_id": delivery.get("provider_message_id"),
            "provider_status": delivery.get("provider_status"),
        }
    )
    main_api._audit(
        case,
        actor.get("email", actor["id"]),
        "PHARMACY_OUTREACH_SENT",
        f"patient-confirmed delivery to {outreach['pharmacy_name']}",
    )
    return {
        "status": "SENT",
        "handoff_id": handoff_id,
        "case_id": case["case_id"],
        "recipient": outreach["pharmacy_email"],
        "sent_at": sent_at,
        "provider_message_id": delivery.get("provider_message_id"),
        "idempotent": False,
    }
