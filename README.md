# HILAL Rx — Phase 0

Deterministic constraint solver. **116 tests green.** Phase 0 is done.

## Run
```bash
pip install ortools fastapi uvicorn pytest httpx
python demo.py                 # the three patients, end to end
python -m pytest tests/ -q     # solver, API and safety gates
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

## Medicine search

The search API combines two deliberately separate layers:

- `data/medicines.json`: 48 manually reviewed, exact-product SmPC display cards.
- `data/nhs_dmd.sqlite3`: generated NHS dm+d product-identity cache.
- `data/sfda_medicines.json`: cached SFDA registered-product identities.

Neither layer creates a solver rule. Only a separately signed `VERIFIED`
profile in `data/profiles/` may produce a schedule.

Every search result exposes a consistent, Lovable-ready clinical page:

```text
GET /api/medicines/{id}/clinical
```

The response always contains Uses (SmPC 4.1), How to take it and food/fasting
(4.2), contraindications (4.3), warnings (4.4), interactions (4.5), pregnancy
and breastfeeding (4.6), side effects (4.8), and exact source metadata. A
section is populated only when exact-product source-backed content exists.
Otherwise it returns `NOT_EXTRACTED` or `SOURCE_MATCH_REQUIRED` with an empty
item list and links to the official MHRA/emc search. Missing clinical content
is never inferred from the product name.

All 48 curated products currently return `COMPLETE` with all eight sections.
The NHS dm+d and SFDA identity catalogues remain separate: unmatched products
keep the same page shape but return `SOURCE_MATCH_REQUIRED` until an exact
product document is manually linked and reviewed.

Every clinical page also includes an `official_documents` section. It reports
`EXACT_PRODUCT_SOURCE_LINKED` only when the selected product has a reviewed
direct document link. All other records receive MHRA and emc search links with
`SOURCE_MATCH_REQUIRED`; a search result is never misrepresented as an exact
product match.

### Import the SFDA catalogue

Create an app and subscribe to Registered Drug Product in the SFDA developer
portal. Put these values in Replit Secrets, never in Git:

```text
SFDA_DRUGS_URL=<subscribed registered-drug list endpoint>
SFDA_TOKEN_URL=<subscribed OAuth token endpoint>
SFDA_CONSUMER_KEY=<consumer key>
SFDA_CONSUMER_SECRET=<consumer secret>
```

Then build the offline cache:

```bash
python scripts/import_sfda_medicines.py
```

### Import the complete NHS dm+d catalogue

dm+d is the NHS standard product dictionary. It contains product names, codes,
brands and packs, but it is not clinical decision support and does not supply a
verified HILAL dose, food rule or warning set.

Create a free NHS TRUD account, subscribe to **NHSBSA dm+d** item `24`, and
accept its Open Government Licence. Put the account's API key in Replit
Secrets:

```text
TRUD_API_KEY=<your private TRUD API key>
```

Then download the latest weekly release and build the indexed local cache:

```bash
python scripts/import_nhs_dmd.py
```

An official ZIP downloaded manually from TRUD can also be imported:

```bash
python scripts/import_nhs_dmd.py --archive path/to/nhsbsa-dmd-release.zip
```

The generated SQLite database is intentionally excluded from Git because the
complete release is large. Run the import once in each deployed environment.
