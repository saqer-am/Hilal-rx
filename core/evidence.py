"""Public, machine-readable evidence for the HILAL Rx demonstration.

This module deliberately separates what is implemented from what is merely
configured or planned. The judge view consumes this manifest so presentation
claims stay aligned with the running backend.
"""

from __future__ import annotations

import os
from collections import Counter

from .profiles import Profile, Status
from .solve import STANDING_ADVISORY


def build_evidence_manifest(profiles: dict[str, Profile]) -> dict:
    raw_counts = Counter(profile.status.value for profile in profiles.values())
    counts = {status.value: raw_counts[status.value] for status in Status}
    solver_eligible = sorted(
        profile.id for profile in profiles.values() if profile.solver_eligible
    )
    solver_blocked = sorted(
        profile.id for profile in profiles.values() if not profile.solver_eligible
    )
    vision_ready = bool(os.getenv("HILAL_AI_EXTRACT_URL", "").strip())

    return {
        "project": {
            "name": "HILAL Rx",
            "build": "HACKATHON_DEMONSTRATOR",
            "purpose": (
                "Test whether a prescriber-authorised medication regimen can fit "
                "inside every non-fasting window, then expose the arithmetic and "
                "route hard cases to a pharmacist."
            ),
        },
        "claim_boundary": {
            "schedules": "Times only; HILAL never selects a medicine or dose.",
            "regimen": "Prescriber-authorised input; never inferred by the solver.",
            "clinical_change": "Human-owned; the arithmetic never self-overrides.",
            "religious_ruling": "Out of scope; users may calibrate to their mosque.",
        },
        "engines": [
            {
                "id": "rx-mirror",
                "label": "Rx Mirror",
                "mode": (
                    "VISION_PROVIDER_WITH_CONFIRMATION_GATE"
                    if vision_ready
                    else "BOUNDED_RULE_COMPILER"
                ),
                "implementation": "core/rx_mirror.py",
                "evidence_endpoint": "/api/intelligence/mirror/compile",
                "does": "Extracts and matches regimen lines, then requires confirmation.",
                "does_not": "It cannot create a dose, frequency, or timing constraint.",
            },
            {
                "id": "adhan-window",
                "label": "Moving-window engine",
                "mode": "DETERMINISTIC_ASTRONOMICAL_CALCULATION",
                "implementation": "core/adhan.py",
                "evidence_endpoint": "/api/calibration/preview",
                "does": "Calculates every iftar-to-fajr window offline.",
                "does_not": "It does not issue a religious ruling.",
            },
            {
                "id": "constraint-solver",
                "label": "Constraint solver",
                "mode": "OR_TOOLS_CP_SAT",
                "implementation": "core/solve.py",
                "evidence_endpoint": "/api/month/solve",
                "does": "Solves dose times against source-backed constraints.",
                "does_not": "It cannot relax a constraint by itself.",
            },
            {
                "id": "minimal-proof",
                "label": "Minimal failure proof",
                "mode": "ASSUMPTION_LITERALS_AND_DELETION_MINIMISATION",
                "implementation": "core/proof.py",
                "evidence_endpoint": "/api/month/solve",
                "does": "Returns the smallest blocking constraint set and arithmetic proof.",
                "does_not": "It does not convert arithmetic into clinical advice.",
            },
            {
                "id": "prescan",
                "label": "Whole-fast prescan",
                "mode": "BINARY_SEARCH_MINIMUM_CONCESSION",
                "implementation": "core/prescan.py",
                "evidence_endpoint": "/api/prescan",
                "does": "Finds the minimum premise change that would cover every day.",
                "does_not": "It never decides whether that change is clinically acceptable.",
            },
            {
                "id": "clinic-autopilot",
                "label": "Clinic Autopilot",
                "mode": "DETERMINISTIC_RISK_PRIORITISATION",
                "implementation": "core/clinic.py",
                "evidence_endpoint": "/api/intelligence/clinic/scan",
                "does": "Ranks up to 100 cases and prepares bounded bilingual briefs.",
                "does_not": "It cannot approve, prescribe, or notify without authority.",
            },
        ],
        "provenance": {
            "profile_count": len(profiles),
            "counts": dict(sorted(counts.items())),
            "solver_eligible_count": len(solver_eligible),
            "solver_eligible_profiles": solver_eligible,
            "solver_blocked_profiles": solver_blocked,
            "rule": (
                "Only SOURCE_REVIEWED or pharmacist-VERIFIED label constraints may "
                "solve in production mode."
            ),
        },
        "model_boundary": {
            "vision_provider_configured": vision_ready,
            "active_extraction_mode": (
                "EXTERNAL_VISION_PROVIDER"
                if vision_ready
                else "BOUNDED_TYPED_RULE_COMPILER"
            ),
            "safety_decisions_use_generative_ai": False,
            "statement": (
                "Generative extraction, when configured, is input assistance only. "
                "Confirmation, provenance gates, CP-SAT feasibility, proofs, and "
                "authority checks remain deterministic."
            ),
        },
        "safety_gates": [
            "Unsourced timing profiles are refused server-side.",
            "Every mirrored regimen line requires explicit confirmation.",
            "Decision links expire and are single-use.",
            "Only a verified pharmacist session may approve or override.",
            "Overrides change a recorded premise and re-run the solver.",
            "Hand-set times are permanently marked PHARMACIST_PRESCRIBED.",
        ],
        "demo_scenarios": [
            {
                "id": "clean",
                "label": "Clean fit",
                "expected": "FITS",
                "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
                "start_date": "2027-02-07",
                "days": 29,
                "medication_ids": ["metformin_500_bd", "atorvastatin_20_od"],
                "prescription_text": (
                    "Metformin 500 mg twice daily with food\n"
                    "Atorvastatin 20 mg once daily"
                ),
                "demo_mode": False,
            },
            {
                "id": "review",
                "label": "Pharmacist review",
                "expected": "TIGHT",
                "calibration": {"city": "Riyadh", "method": "UmmAlQura"},
                "start_date": "2027-02-07",
                "days": 29,
                "medication_ids": ["metformin_500_bd", "gliclazide_mr_od"],
                "prescription_text": (
                    "Metformin 500 mg twice daily with food\n"
                    "Gliclazide MR 30 mg once daily with food"
                ),
                "demo_mode": False,
            },
            {
                "id": "impossible",
                "label": "Arithmetic collision",
                "expected": "IMPOSSIBLE",
                "calibration": {"city": "London", "method": "MWL"},
                "start_date": "2026-07-15",
                "days": 30,
                "medication_ids": ["cefalexin_500_q8h"],
                "prescription_text": "Cefalexin 500 mg every 8 hours",
                "demo_mode": False,
            },
        ],
        "advisory": STANDING_ADVISORY,
    }
