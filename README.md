# HILAL Rx - Phase 0 / Integration Backend

Deterministic medication-scheduling backend for the Kanz HILAL Rx build.

The core rule remains: the LLM may parse messy input and write human-readable
output, but it never decides a medicine time, dose, clinical verdict, rescue, or
approval. The solver and API gates do that deterministically.

## Run

```bash
pip install -r requirements.txt
python demo.py
python -m pytest tests/ -q
uvicorn api.main:app --host 0.0.0.0 --port 8000
```

`.replit` is configured so Replit's Run button starts the API.

## Current Verification

- `python demo.py` runs the three demo patients end to end.
- `python -m pytest tests/ -q` passes 42 tests.
- The only current warning is a FastAPI/Starlette `TestClient` dependency
  warning. It does not affect runtime behavior.

## Demo Fixture Strategy

Patient 3 intentionally uses the `long_fast_stress` London fixture: 15 h fast,
9 h eating window. The current blocking medicine is still
`demo_tds_oral`, an explicitly synthetic TDS profile. Before submission, replace
that profile with a real sourced TDS oral medicine from its SPC, then mark it
`VERIFIED` only after manual verification.

Do not use a contested empty-stomach interaction as the flagship impossibility
proof. The money shot should rest on arithmetic alone: three doses at six-hour
minimum spacing need a 12 h span, and the London eating window has 9 h.

## Main Files

- `core/window.py` - eating-window calculation. Everything is minutes from iftar.
- `core/profiles.py` - drug rule schema plus the verification gate.
- `core/solve.py` - CP-SAT model plus deletion-based MUS minimisation.
- `core/proof.py` - arithmetic proof renderer.
- `core/fixtures.py` - preloaded demo patients and prayer-time windows.
- `api/main.py` - FastAPI service and server-side safety gates.
- `data/profiles/` - demo drug profiles.
- `data/fixtures/` - demo windows and patients.

## API Contract For Lovable

Use these directly from the UI:

```text
GET  /api/profiles
GET  /api/windows
GET  /api/demo/patients
GET  /api/demo/patients/{key}
POST /api/demo/patients/{key}/case
POST /api/case
GET  /api/case/{case_id}
POST /api/case/{case_id}/refer
GET  /api/review/{token}
POST /api/review/{token}/approve
POST /api/review/{token}/revise
POST /api/review/{token}/reject
POST /api/review/{token}/select-rescue
POST /api/case/{case_id}/reminders
GET  /api/case/{case_id}/audit
```

`POST /api/case` accepts:

```json
{
  "window_key": "riyadh_ramadan",
  "medication_ids": ["metformin_500_bd", "atorvastatin_20_od"],
  "demo_mode": true,
  "auto_refer": false
}
```

`window_key` is optional. If omitted, use explicit `iftar` and `suhoor_end`.
`auto_refer` is for n8n-style workflows that need the pharmacist review URL in
the first response.

## Safety Gates

These are enforced server-side and tested:

1. `PHARMACIST_VERIFY` profiles never solve, even in demo mode.
2. `DEMO_SYNTHETIC` profiles solve only when `demo_mode=true`.
3. Patients see no actionable times before pharmacist approval.
4. Reminders return `403` unless the case is `APPROVED`.
5. Rescue options must exist in the pre-approved rescue database.
6. Review tokens are single-use.
7. Review tokens expire server-side.
8. Every major action is audited.

## What This Is Not Yet

This is not the full Kanz product yet. It does not include:

- Lovable UI
- n8n workflows
- Gmail / Google Calendar / Google Sheets integrations
- LLM medication-list parsing
- real verified medicine profiles

Those layers should call this API. Do not move clinical or scheduling logic into
Lovable or n8n.

## Drug Profile Work

Every profile in `data/profiles/` is currently `DEMO_SYNTHETIC` or
`PHARMACIST_VERIFY`. Replace demo values with sourced rules only after manual
verification.

Use honest provenance:

```json
{
  "status": "VERIFIED",
  "source_document": "SPC, electronic Medicines Compendium, product name, accessed 2026-07-13",
  "source_section": "4.2 Posology and method of administration",
  "verified_by": "self-sourced, pending pharmacist review",
  "verified_at": "2026-07-13"
}
```

Do not invent clinical rule values in code.
