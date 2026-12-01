"""Judge-facing evidence manifest for the running HILAL Rx build."""

from fastapi import APIRouter

from core.evidence import build_evidence_manifest
from core.profiles import load_profiles

router = APIRouter(prefix="/api/evidence", tags=["evidence"])
PROFILES = load_profiles()


@router.get("/manifest")
def evidence_manifest():
    return build_evidence_manifest(PROFILES)
