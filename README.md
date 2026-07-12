# HILAL Rx — Phase 0

Deterministic constraint solver. **32 tests green.** Phase 0 is done.

## Run
```bash
pip install ortools fastapi uvicorn pytest httpx
python demo.py                 # the three patients, end to end
python -m pytest tests/ -q     # 32 tests: solver + safety gates
uvicorn api.main:app --reload  # the API
```

## What this is
- `core/window.py`  — eating window. **Everything is minutes-from-iftar.** Never wall-clock.
- `core/profiles.py`— drug rules + **the VERIFIED gate**.
- `core/solve.py`   — CP-SAT model, assumption literals, **deletion-based MUS** for the minimal blocking set.
- `core/proof.py`   — the arithmetic proof.
- `api/main.py`     — state machine + **server-side gates**.

## The gates (tested, server-side)
1. Unverified rule → solver refuses (422). `PHARMACIST_VERIFY` never solves, in any mode.
2. Patient sees **no actionable times** before approval. Constraints only.
3. Reminders → **403 unless APPROVED**.
4. Rescue options must exist in the pre-approved database. Nothing generated.
5. Review tokens are single-use.
6. Every action is audited.

## YOUR JOB
Every profile in `data/profiles/` is `DEMO_SYNTHETIC` with `TODO:` sources.
**Replace them with real, sourced, pharmacist-verified rules.** That database
is the moat. Do not let a coding agent fill it in.

Flip `demo_mode=False` and the solver refuses to run until they are `VERIFIED`.
That is the point.
