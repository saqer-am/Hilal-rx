# HILAL Rx - Fasting-aware medication intelligence

The backend includes a deterministic constraint solver and 217 tests covering scheduling, clinical safety gates and API behaviour.

## Run
```bash
pip install ortools fastapi uvicorn pytest httpx adhanpy
python demo.py                 # the three patients, end to end
python -m pytest tests/ -q     # solver, API and safety gates
uvicorn api.main:app --reload  # the API
```

## What this is
- `core/window.py`  — eating window. **Everything is minutes-from-iftar.** Never wall-clock.
- `core/profiles.py`— drug rules + the provenance gate.
- `core/solve.py`   — CP-SAT model, assumption literals, deletion-based MUS, and immutable recorded-dose recovery.
- `core/proof.py`   — the arithmetic proof.
- `api/main.py`     — state machine + **server-side gates**.

## The gates (tested, server-side)
1. Unverified rule → solver refuses (422). `PHARMACIST_VERIFY` never solves, in any mode.
2. A clean mathematical fit is visible immediately with the standing pharmacist advisory.
3. Reminders → **403 unless APPROVED**.
4. Rescue options must exist in the pre-approved database. Nothing generated.
5. Review tokens are single-use.
6. The review token grants case access; only an actively verified pharmacist
   session grants authority to decide.
7. Demonstration pharmacists cannot act on non-demonstration cases.
8. Referring a case requires an authenticated sender; running the calculation does not.
9. Every action is audited.
10. External pharmacy email drafts require patient authentication and explicit
    consent; preparing a draft never sends it.

## Patient and pharmacist portals

HILAL uses one backend with optional patient identity and separate,
server-enforced professional authority:

- Anonymous patients can calibrate, search, calculate, and inspect results.
- `PATIENT` sign-in is optional and is used for account-linked actions such as
  referring a case to a pharmacist.
- `PHARMACIST` can enter onboarding, but clinical tools remain blocked until
  professional verification is `VERIFIED` and unexpired.
- `CLINIC_ADMIN` can record the result of a manual regulator and workplace
  check, but cannot make clinical decisions unless separately registered as a
  pharmacist.

Passwords use salted PBKDF2-HMAC hashes. Session tokens are random, stored only
as SHA-256 hashes, expire, and can be revoked. Pharmacist applications retain
the verification outcome and audit record, not copies of identity documents.

Professional verification records jurisdiction, regulator, registration
number, legal-name match, profession match, active-registration check,
workplace-email check, checker, time, expiry, and prescribing authority as a
separate permission.

```text
POST /api/auth/register
POST /api/auth/login
GET  /api/auth/me
POST /api/pharmacist/verification/apply
GET  /api/pharmacist/dashboard             # VERIFIED pharmacist only
GET  /api/admin/pharmacists/pending         # CLINIC_ADMIN only
POST /api/admin/pharmacists/{id}/decision   # CLINIC_ADMIN only
```

The labelled hackathon identities are disabled by default. To enable them in a
demonstration environment only:

```text
HILAL_ENABLE_DEMO_AUTH=1
```

Never enable that flag for production patient data. Demo identities are also
hard-blocked from every case where `demo_mode` is false.

The current synthetic pharmacist presenter is **Dr Rayan Al-Anezi**. This is a
labelled demonstration record with no claimed real registration or prescriber
authority.

## Pharmacy Connect

Patients can use consent-triggered OpenStreetMap discovery to locate nearby
pharmacies. If a pharmacy does not use HILAL, `POST /api/pharmacy-outreach/draft`
compiles a standalone review email from the
recorded medicine names, fasting window and real solver result. It uses a
bounded deterministic template, excludes diagnosis and review credentials,
records an audit event, and leaves sending under patient control. The same
payload can be delivered through the included n8n workflow only after the
patient reviews it and gives a second explicit confirmation. HILAL records the
provider receipt and prevents duplicate sends.

## Provenance tiers

- `VERIFIED`: independently pharmacist-signed label constraints.
- `SOURCE_REVIEWED`: exact-product label facts reviewed against a named SmPC;
  solver-eligible but explicitly not pharmacist-countersigned.
- `PRESCRIPTION_RECORDED`: structured frequency, spacing, or meal-timing facts
  explicitly copied from a current prescription or dispensing label and
  confirmed by the patient. These rules are case-scoped and solver-eligible;
  HILAL never infers them from medicine identity or free text.
- `PHARMACIST_VERIFY`: incomplete or unsourced, always solver-blocked.
- `DEMO_SYNTHETIC`: allowed only with `demo_mode=True` and visibly stamped.

The prescribed regimen belongs to the patient and prescriber. HILAL never
invents or changes `doses_per_day`. It can combine eligible label-derived
constraints with explicit patient-confirmed prescription timing facts, while
recording the provenance of both.

The one-click interaction demo combines exact-product levothyroxine and
Calceos profiles. It enforces the levothyroxine SmPC requirement to keep
calcium salts at least four hours away, while the calcium frequency and
same-medicine spacing remain explicit prescription-recorded facts. This
demonstrates pairwise regimen reasoning without inventing a dose or claiming
that the pair is inherently impossible.

## Intelligence workspace

`/api/intelligence/*` exposes four bounded engines. Natural-language parsing is
never the clinical decision boundary.

1. **Rx Mirror** structures prescription text or configured OCR output, but
   emits no solver profile until every exact product and prescribed frequency
   is confirmed.
2. **Clinic Autopilot** ranks up to 100 cases by deterministic outcomes and can
   dispatch only non-clean briefs to a configured n8n webhook.
3. **Live Rescue** preserves recorded administrations as immutable facts and
   re-solves remaining times. Missed-dose, vomiting, overdose, and similar
   clinical events are referred; no catch-up or double dose is invented.
4. **Journey Twin** converts confirmed local itinerary and dose clocks to UTC,
   exposing the true elapsed interval across time zones without issuing a
   religious ruling or proposing a dose.

## n8n automation

The published `HILAL Rx - Automation gateway` and four importable workflow
sources live in [`n8n/`](n8n/). The cloud gateway currently provides:

- authenticated referral, review-complete and reviewed-reminder events;
- non-clean Clinic Autopilot queue composition;
- exact-draft external-pharmacy handling after a second patient confirmation;
- idempotent judged-demo delivery to a visible n8n Data Table outbox;
- a 17-node, three-stage canvas with five independently inspectable event-policy
  routes and an explicit unsupported-event response;
- a hard `503` gate for non-demo delivery until a real provider is connected.

`GET /api/automation/status` reports which providers are configured without
exposing URLs or keys. Automation is notification-only: it cannot approve,
reject, prescribe, relax a constraint, verify a pharmacist, or change the
reviewed message. See [`n8n/README.md`](n8n/README.md) for the published URL,
test evidence and deployment secrets setup.

Key endpoints:

```text
POST /api/intelligence/rescue/parse
POST /api/intelligence/rescue/recover
POST /api/intelligence/journey/parse
POST /api/intelligence/journey/audit
POST /api/intelligence/clinic/scan
POST /api/intelligence/clinic/notify
```

## Live evidence room

`GET /api/evidence/manifest` publishes the running build's engine modes,
provenance counts, model boundary, safety gates, and three source-reviewed demo
scenarios. The frontend `/evidence` route executes the real parser, source gate,
moving-window calculation, prescan, and month solver in sequence and displays
the measured API duration and output of each stage. The manifest explicitly
states whether a vision provider is configured; the typed rule compiler is
never presented as a model run.

The submission narrative, media checklist, claim boundaries, and competency
evidence are maintained in `KANZ_SUBMISSION.md`. The matching recording
sequence is in `DEMO_VIDEO_SCRIPT.md`.

## Medicine search

The search API combines two deliberately separate layers:

- `data/medicines.json`: 81 manually reviewed, exact-product SmPC display cards.
- `data/nhs_dmd.sqlite3`: generated NHS dm+d product-identity cache.
- `data/sfda_medicines.json`: cached SFDA registered-product identities.

Catalogue identity alone never creates a solver rule. A schedule may use a
separately maintained `SOURCE_REVIEWED` or pharmacist-signed `VERIFIED`
profile in `data/profiles/`, or a case-scoped `PRESCRIPTION_RECORDED` rule when
the patient explicitly records structured timing instructions from a current
prescription or dispensing label. Free text is never converted into a rule.

Every search result exposes a consistent, UI-ready clinical page:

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

All 81 curated products currently return `COMPLETE` with all eight sections.
The NHS dm+d and SFDA identity catalogues remain separate: unmatched products
keep the same page shape but return `SOURCE_MATCH_REQUIRED` until an exact
product document is manually linked and reviewed. They may still be added to
a regimen and checked when the patient records explicit structured frequency,
spacing, or meal-timing instructions from their current prescription.

Every clinical page also includes an `official_documents` section. It reports
`EXACT_PRODUCT_SOURCE_LINKED` only when the selected product has a reviewed
direct document link. All other records receive MHRA and emc search links with
`SOURCE_MATCH_REQUIRED`; a search result is never misrepresented as an exact
product match.

### Import the SFDA catalogue

Create an app and subscribe to Registered Drug Product in the SFDA developer
portal. Put these values in deployment secrets, never in Git:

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
accept its Open Government Licence. Put the account's API key in deployment
secrets:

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
