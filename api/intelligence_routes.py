"""Bounded intelligence endpoints for Rx Mirror, Resilience Twin, and clinics."""

from __future__ import annotations

import json
import os
import secrets
import urllib.error
import urllib.request
from datetime import date as Date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.adhan import Calibration, WindowImplausible
from core.clinic import ClinicCase, triage_clinic
from core.journey import JourneyDosePair, JourneyItinerary, audit_journey, parse_itinerary
from core.live_rescue import RescueEvent, parse_rescue_event, recover_day
from core.medicine_catalog import load_medicines
from core.nhs_catalog import NhsDmdCache
from core.profiles import UnverifiedProfileError, load_profiles
from core.resilience import RoutineProfile, parse_routine, stress_test_month
from core.rx_mirror import MirrorRefused, compile_regimen, confirm_manifest
from core.teach_back import create_session, evaluate_response
from api.auth_routes import enforce_demo_scope, require_verified_pharmacist

router = APIRouter(prefix="/api/intelligence", tags=["intelligence"])
PROFILES = load_profiles()
MEDICINES = load_medicines()
NHS_CACHE = NhsDmdCache()
MIRROR_MANIFESTS: dict[str, dict] = {}
TEACH_BACK_SESSIONS: dict[str, dict] = {}
MAX_MANIFESTS = 500
MAX_PROVIDER_RESPONSE_BYTES = 100_000


class CalibrationIn(BaseModel):
    city: str = "Riyadh"
    method: str = "UmmAlQura"
    fajr_offset_min: int = Field(0, ge=-60, le=60)
    maghrib_offset_min: int = Field(0, ge=-60, le=60)
    lat: float | None = None
    lon: float | None = None
    tz: str | None = None

    def build(self) -> Calibration:
        return Calibration(
            city=self.city,
            method=self.method,
            fajr_offset_min=self.fajr_offset_min,
            maghrib_offset_min=self.maghrib_offset_min,
            lat=self.lat,
            lon=self.lon,
            tz=self.tz,
        )


class MirrorCompileIn(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    source_type: str = "typed_text"


class MirrorImageIn(BaseModel):
    image_data_url: str = Field(min_length=32, max_length=8_000_000)
    source_type: str = "prescription_photo"


class MirrorConfirmationIn(BaseModel):
    line_index: int = Field(ge=0)
    catalogue_id: str
    prescribed_frequency_per_day: int | None = Field(None, ge=1, le=24)


class MirrorConfirmIn(BaseModel):
    confirmations: list[MirrorConfirmationIn]


class RoutineParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class RoutineIn(BaseModel):
    iftar_delay_min: int = Field(0, ge=0, le=180)
    suhoor_advance_min: int = Field(0, ge=0, le=180)
    variability_min: int = Field(0, ge=0, le=180)
    confirmed: bool = False
    source_text: str = ""
    unmodelled_factors: list[str] = []

    def build(self) -> RoutineProfile:
        return RoutineProfile(
            iftar_delay_min=self.iftar_delay_min,
            suhoor_advance_min=self.suhoor_advance_min,
            variability_min=self.variability_min,
            confirmed=self.confirmed,
            source_text=self.source_text,
            unmodelled_factors=tuple(self.unmodelled_factors),
        )


class ResilienceIn(BaseModel):
    calibration: CalibrationIn = CalibrationIn()
    start_date: Date
    days: int = Field(30, ge=1, le=40)
    medication_ids: list[str] = Field(min_length=1)
    routine: RoutineIn
    demo_mode: bool = False


class ClinicPatientIn(BaseModel):
    case_id: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=120)
    calibration: CalibrationIn = CalibrationIn()
    start_date: Date
    days: int = Field(30, ge=1, le=40)
    medication_ids: list[str] = Field(min_length=1)
    routine: RoutineIn | None = None
    demo_mode: bool = False


class ClinicIn(BaseModel):
    patients: list[ClinicPatientIn] = Field(min_length=1, max_length=100)


class ClinicNotifyIn(ClinicIn):
    pharmacist_queue_id: str = Field(min_length=1, max_length=80)


class RescueParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    medication_ids: list[str] = Field(min_length=1)


class RescueEventIn(BaseModel):
    kind: str
    profile_id: str | None = None
    dose_index: int = Field(0, ge=0, le=23)
    delay_min: int | None = Field(None, ge=-720, le=720)
    actual_time: str | None = None
    current_offset_min: int | None = Field(None, ge=0, le=1439)
    clinical_reason: str | None = None

    def build(self) -> RescueEvent:
        return RescueEvent(**self.model_dump())


class RescueIn(BaseModel):
    calibration: CalibrationIn = CalibrationIn()
    date: Date
    medication_ids: list[str] = Field(min_length=1)
    events: list[RescueEventIn] = Field(min_length=1, max_length=24)
    current_time: str | None = None
    current_offset_min: int | None = Field(None, ge=0, le=1439)
    confirmed: bool = False
    demo_mode: bool = False


class JourneyParseIn(BaseModel):
    text: str = Field(min_length=1, max_length=3000)
    medication_ids: list[str] = Field(min_length=1)


class JourneyItineraryIn(BaseModel):
    origin_city: str
    destination_city: str
    departure_local: str
    arrival_local: str
    confirmed: bool = False

    def build(self) -> JourneyItinerary:
        return JourneyItinerary(**self.model_dump())


class JourneyDosePairIn(BaseModel):
    profile_id: str
    last_dose_local: str
    next_dose_local: str

    def build(self) -> JourneyDosePair:
        return JourneyDosePair(**self.model_dump())


class JourneyIn(BaseModel):
    medication_ids: list[str] = Field(min_length=1)
    itinerary: JourneyItineraryIn
    dose_pairs: list[JourneyDosePairIn] = Field(min_length=1, max_length=24)
    demo_mode: bool = False


class TeachBackSessionIn(BaseModel):
    calibration: CalibrationIn = CalibrationIn()
    date: Date
    medication_ids: list[str] = Field(min_length=1)
    demo_mode: bool = False


class TeachBackEvaluateIn(BaseModel):
    response: str = Field(min_length=1, max_length=4000)


def _profiles(ids: list[str]):
    missing = [profile_id for profile_id in ids if profile_id not in PROFILES]
    if missing:
        raise HTTPException(404, f"unknown medication profiles: {missing}")
    return [PROFILES[profile_id] for profile_id in ids]


def _store_manifest(manifest: dict) -> dict:
    if len(MIRROR_MANIFESTS) >= MAX_MANIFESTS:
        MIRROR_MANIFESTS.pop(next(iter(MIRROR_MANIFESTS)))
    manifest_id = secrets.token_urlsafe(10)
    stored = {**manifest, "manifest_id": manifest_id}
    MIRROR_MANIFESTS[manifest_id] = stored
    return stored


def _clinic_cases(patients: list[ClinicPatientIn]) -> list[ClinicCase]:
    return [
        ClinicCase(
            case_id=patient.case_id,
            label=patient.label,
            calibration=patient.calibration.build(),
            start_date=patient.start_date,
            days=patient.days,
            profiles=_profiles(patient.medication_ids),
            routine=patient.routine.build() if patient.routine else None,
            demo_mode=patient.demo_mode,
        )
        for patient in patients
    ]


def _compile(text: str, source_type: str) -> dict:
    try:
        manifest = compile_regimen(
            text,
            MEDICINES,
            PROFILES,
            source_type=source_type,
            nhs_cache=NHS_CACHE,
        )
    except MirrorRefused as exc:
        raise HTTPException(422, str(exc)) from exc
    return _store_manifest(manifest)


@router.get("/status")
def intelligence_status():
    provider_configured = bool(os.getenv("HILAL_AI_EXTRACT_URL", "").strip())
    notification_configured = bool(
        os.getenv("HILAL_N8N_CLINIC_WEBHOOK_URL", "").strip()
    )
    return {
        "rx_mirror": {
            "typed_compiler_ready": True,
            "photo_provider_configured": provider_configured,
            "mode": (
                "VISION_PROVIDER_AND_CONFIRMATION_GATE"
                if provider_configured
                else "BOUNDED_TYPED_DEMO"
            ),
            "notice": (
                "Photo extraction is available only when HILAL_AI_EXTRACT_URL "
                "is configured. HILAL never fabricates OCR output."
            ),
        },
        "resilience_twin": {"ready": True, "mode": "DETERMINISTIC_STRESS_TEST"},
        "clinic_autopilot": {
            "ready": True,
            "max_patients_per_batch": 100,
            "notification_provider_configured": notification_configured,
            "notice": (
                "Only non-clean case briefs are dispatched, and only when "
                "HILAL_N8N_CLINIC_WEBHOOK_URL is configured."
            ),
        },
        "live_rescue": {
            "ready": True,
            "mode": "RECORDED_FACTS_PLUS_DETERMINISTIC_RESOLVE",
            "notice": "Clinical events are referred; HILAL never invents a catch-up dose.",
        },
        "journey_twin": {
            "ready": True,
            "mode": "CONFIRMED_LOCAL_CLOCKS_TO_UTC",
            "notice": "Elapsed intervals are audited without making a religious ruling.",
        },
        "teach_back": {
            "ready": True,
            "mode": "SCHEDULE_BOUND_COMPREHENSION_CHECK",
            "languages": ["en", "ar"],
            "notice": "Understanding is compared with an existing schedule; no advice is generated.",
        },
    }


@router.post("/mirror/compile")
def mirror_compile(body: MirrorCompileIn):
    return _compile(body.text, body.source_type)


@router.post("/mirror/image/compile")
def mirror_image_compile(body: MirrorImageIn):
    provider_url = os.getenv("HILAL_AI_EXTRACT_URL", "").strip()
    if not provider_url:
        raise HTTPException(
            503,
            "photo extraction provider is not configured; use typed demo text or configure HILAL_AI_EXTRACT_URL",
        )
    if not body.image_data_url.startswith("data:image/"):
        raise HTTPException(422, "image_data_url must be an image data URL")

    request_body = json.dumps(
        {"image_data_url": body.image_data_url, "task": "prescription_to_text"}
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    provider_key = os.getenv("HILAL_AI_EXTRACT_KEY", "").strip()
    if provider_key:
        headers["Authorization"] = f"Bearer {provider_key}"
    request = urllib.request.Request(
        provider_url, data=request_body, headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw_response = response.read(MAX_PROVIDER_RESPONSE_BYTES + 1)
            if len(raw_response) > MAX_PROVIDER_RESPONSE_BYTES:
                raise ValueError("photo extraction provider response is too large")
            payload = json.loads(raw_response.decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise HTTPException(502, "photo extraction provider failed") from exc

    extracted_text = str(payload.get("text", "")).strip()
    if not extracted_text:
        raise HTTPException(
            422,
            "the provider returned no readable prescription text; retake the image or type the label",
        )
    return _compile(extracted_text, body.source_type)


@router.get("/mirror/{manifest_id}")
def mirror_get(manifest_id: str):
    manifest = MIRROR_MANIFESTS.get(manifest_id)
    if not manifest:
        raise HTTPException(404, "no such mirror manifest")
    return manifest


@router.post("/mirror/{manifest_id}/confirm")
def mirror_confirm(manifest_id: str, body: MirrorConfirmIn):
    manifest = MIRROR_MANIFESTS.get(manifest_id)
    if not manifest:
        raise HTTPException(404, "no such mirror manifest")
    try:
        confirmed = confirm_manifest(
            manifest,
            [item.model_dump() for item in body.confirmations],
            PROFILES,
        )
    except MirrorRefused as exc:
        raise HTTPException(422, str(exc)) from exc
    confirmed["manifest_id"] = manifest_id
    MIRROR_MANIFESTS[manifest_id] = confirmed
    return confirmed


@router.post("/routine/parse")
def routine_parse(body: RoutineParseIn):
    try:
        return parse_routine(body.text)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/resilience/scan")
def resilience_scan(body: ResilienceIn):
    try:
        return stress_test_month(
            _profiles(body.medication_ids),
            body.calibration.build(),
            body.start_date,
            body.days,
            body.routine.build(),
            demo_mode=body.demo_mode,
        ).as_dict()
    except (UnverifiedProfileError, WindowImplausible, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/rescue/parse")
def rescue_parse(body: RescueParseIn):
    try:
        return parse_rescue_event(body.text, _profiles(body.medication_ids))
    except (UnverifiedProfileError, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/rescue/recover")
def rescue_recover(body: RescueIn):
    try:
        return recover_day(
            _profiles(body.medication_ids),
            body.calibration.build(),
            body.date,
            [event.build() for event in body.events],
            current_time=body.current_time,
            current_offset_min=body.current_offset_min,
            confirmed=body.confirmed,
            demo_mode=body.demo_mode,
        )
    except (UnverifiedProfileError, WindowImplausible, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/journey/parse")
def journey_parse(body: JourneyParseIn):
    try:
        return parse_itinerary(body.text, _profiles(body.medication_ids))
    except (UnverifiedProfileError, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/journey/audit")
def journey_audit(body: JourneyIn):
    try:
        return audit_journey(
            _profiles(body.medication_ids),
            body.itinerary.build(),
            [pair.build() for pair in body.dose_pairs],
            demo_mode=body.demo_mode,
        )
    except (UnverifiedProfileError, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/teach-back/session")
def teach_back_session(body: TeachBackSessionIn):
    try:
        session = create_session(
            _profiles(body.medication_ids),
            body.calibration.build(),
            body.date,
            demo_mode=body.demo_mode,
        )
    except (UnverifiedProfileError, WindowImplausible, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    if len(TEACH_BACK_SESSIONS) >= MAX_MANIFESTS:
        TEACH_BACK_SESSIONS.pop(next(iter(TEACH_BACK_SESSIONS)))
    TEACH_BACK_SESSIONS[session["session_id"]] = session
    return session


@router.post("/teach-back/{session_id}/evaluate")
def teach_back_evaluate(session_id: str, body: TeachBackEvaluateIn):
    session = TEACH_BACK_SESSIONS.get(session_id)
    if not session:
        raise HTTPException(404, "no such teach-back session")
    try:
        result = evaluate_response(session, body.response)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    session["last_result"] = result
    return result


@router.post("/clinic/scan")
def clinic_scan(body: ClinicIn, actor: dict = Depends(require_verified_pharmacist)):
    enforce_demo_scope(actor, demo_mode=all(patient.demo_mode for patient in body.patients))
    try:
        return triage_clinic(_clinic_cases(body.patients))
    except (UnverifiedProfileError, WindowImplausible, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/clinic/notify")
def clinic_notify(body: ClinicNotifyIn, actor: dict = Depends(require_verified_pharmacist)):
    enforce_demo_scope(actor, demo_mode=all(patient.demo_mode for patient in body.patients))
    webhook_url = os.getenv("HILAL_N8N_CLINIC_WEBHOOK_URL", "").strip()
    if not webhook_url:
        raise HTTPException(
            503,
            "clinic notification provider is not configured; configure HILAL_N8N_CLINIC_WEBHOOK_URL",
        )
    try:
        triage = triage_clinic(_clinic_cases(body.patients))
    except (UnverifiedProfileError, WindowImplausible, KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc

    review_cases = [
        {
            "case_id": item["case_id"],
            "category": item["category"],
            "priority_score": item["priority_score"],
            "brief": item["brief"],
        }
        for item in triage["queue"]
        if item["category"] != "CLEAN"
    ]
    if not review_cases:
        return {
            "status": "NOTHING_TO_DISPATCH",
            "pharmacist_queue_id": body.pharmacist_queue_id,
            "dispatched_case_ids": [],
        }

    request_body = json.dumps(
        {
            "event": "HILAL_CLINIC_QUEUE_READY",
            "pharmacist_queue_id": body.pharmacist_queue_id,
            "cases": review_cases,
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    webhook_key = os.getenv("HILAL_N8N_WEBHOOK_KEY", "").strip()
    if webhook_key:
        headers["Authorization"] = f"Bearer {webhook_key}"
    request = urllib.request.Request(
        webhook_url, data=request_body, headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw_response = response.read(MAX_PROVIDER_RESPONSE_BYTES + 1)
            if len(raw_response) > MAX_PROVIDER_RESPONSE_BYTES:
                raise ValueError("clinic notification response is too large")
            provider_status = response.status
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise HTTPException(502, "clinic notification provider failed") from exc

    return {
        "status": "DISPATCHED",
        "provider_status": provider_status,
        "pharmacist_queue_id": body.pharmacist_queue_id,
        "dispatched_case_ids": [item["case_id"] for item in review_cases],
        "notice": "Only arithmetic briefs requiring review were dispatched.",
    }
