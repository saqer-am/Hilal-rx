# HILAL Rx - Complete Claude Handoff

**Current as of:** 19 July 2026

**Backend repository:** `saqer-am/Hilal-rx`

**Frontend repository:** `saqer-am/hilal-fast-aid`

**Status:** live, working hackathon demonstrator with a published, authenticated n8n demo-delivery gateway. The judged-demo outbox is live; a real external email/SMS provider credential is intentionally not configured.

This document is the current source of truth. It replaces older handoffs that described an unfinished backend, no frontend, no authentication, or fewer curated medicines.

## 1. What HILAL Rx Is

HILAL Rx is a fasting-aware medication timing system for patients and pharmacists. It answers a narrower and more defensible question than a general medication adviser:

> Can the patient's existing prescriber-authorised regimen fit between iftar and the suhoor cutoff on every night of the fast while satisfying the recorded label-derived timing constraints?

HILAL calculates the changing fasting window, solves the timing problem, shows a readable month forecast, and escalates only when a human decision is needed. It does not select a treatment, diagnose, create a dose, alter a prescribed frequency, or silently overrule a prescription.

The product has two connected experiences:

- **Patient workspace:** no account is required to calculate, search medicines, enter prescription instructions, or inspect a result. Sign-in is optional until the patient shares a case, messages a pharmacist, or prepares an external pharmacy handoff.
- **Pharmacist portal:** sign-in and active professional verification are server-enforced. Pharmacists receive patient cases, communicate with the patient, inspect evidence, agree or return a plan, and make bounded documented decisions.

## 2. The Core Product Story

1. The patient calibrates city, prayer calculation method, start date, length of fast, and optional mosque offsets.
2. HILAL calculates every iftar-to-suhoor eating window offline.
3. The patient searches the UK medicine catalogue or opens one of 81 curated exact-product information pages.
4. The patient records the prescription regimen. HILAL trusts that regimen as prescriber-authorised input; it does not infer a new frequency.
5. The month engine solves each night independently.
6. A clean fit appears immediately with readable times and a standing pharmacist advisory.
7. A tight case shows the exact minimum arithmetic requirement and offers pharmacist review.
8. An impossible case shows a minimal blocking proof and does not fabricate a timetable.
9. A signed-in patient can send the case into the HILAL pharmacist queue and exchange private messages.
10. If the pharmacy does not use HILAL, Pharmacy Connect prepares a standalone, privacy-minimal review email that the patient can inspect, copy, or open in their email app.
11. A pharmacist can agree an unchanged fit, return it for prescription review, reject fasting timing, relax only whitelisted premises and re-solve, or manually prescribe times while explicitly owning the decision.
12. Reviewed schedules can release reminders and calendar events. Unreviewed clinical changes cannot.

## 3. Constraint Engine and Arithmetic Proof

The backend uses Python, FastAPI, OR-Tools CP-SAT, and an offline adhan engine.

- Times are normalised across midnight into one continuous eating-window coordinate system.
- Constraints cover route, food state, minimum/maximum interval, meal gaps, anchors, pairwise spacing, fasting hazards, and narrow-therapeutic-index escalation.
- The objective prefers practical placements without weakening hard constraints.
- Infeasible cases use assumption literals and deletion-based minimisation to identify a small blocking set.
- The solver reports arithmetic rather than a vague warning.
- The solver never returns clinical approval. Its result begins as a computation, and authority remains separate.
- Every response includes: `Always confirm timing changes with your pharmacist.`

The whole-fast prescan distinguishes:

- **First failure:** the first night on which the regimen stops fitting.
- **Tightest night:** the night with the smallest eating window and usually the binding requirement.
- **Minimum concession:** the smallest permitted input change that would make every night fit. Tests subtract one minute and prove the month fails, so the number is genuinely minimal.

## 4. Verification and Provenance Model

There are five profile statuses:

- `SOURCE_REVIEWED`: exact-product label facts were reviewed against a named SmPC. These label-derived constraints may solve.
- `VERIFIED`: a higher future tier for genuine named pharmacist countersignature. There are currently zero profiles at this tier.
- `PRESCRIPTION_RECORDED`: case-scoped structured timing facts explicitly copied from a current prescription or dispensing label and confirmed by the patient. These may solve, but free text and catalogue identity never create them.
- `PHARMACIST_VERIFY`: incomplete or unsourced constraint placeholder. It is solver-blocked.
- `DEMO_SYNTHETIC`: illustrative arithmetic-only profile. It solves only in demo mode and always carries a demonstration warning.

Current profile count: **12**.

- 6 `SOURCE_REVIEWED`: `atorvastatin_20_od`, `calceos_500_400_bd`, `cefalexin_500_q8h`, `gliclazide_mr_od`, `levothyroxine_100_od`, `metformin_500_bd`.
- 4 `DEMO_SYNTHETIC`: `demo_od_rescue`, `demo_tds_oral`, `demo_tds_tight`, `omeprazole_20_od`.
- 2 `PHARMACIST_VERIFY`: `amlodipine_5_od_source_candidate`, `unverified_example`.
- 0 `VERIFIED`.

Important distinction:

- Prescription frequency is the patient's prescriber-authorised input.
- Route, spacing, and food facts may be source-reviewed exact-product constraints or explicit prescription-recorded facts; their provenance stays visible.
- National catalogue inclusion alone never grants solver eligibility.
- Any catalogue product can become solver-eligible for that case when the patient explicitly records structured prescribed frequency plus at least one timing instruction such as a minimum gap or meal anchor, then confirms its prescription/label source.
- HILAL never parses notes into clinical constraints, invents missing instructions, or lets a pharmacist silently relax a recorded prescriber instruction.
- Frontend medicine cards avoid presenting technical verification badges as patient-facing authority, while the backend keeps full provenance and hard gates.

## 5. Offline Fasting Calendar

The adhan/calendar engine runs without a live prayer API.

- 22 bundled cities across Saudi Arabia, the Gulf, UK, Europe, North America, and Asia.
- 10 calculation methods including UmmAlQura, MWL, Egyptian, Karachi, ISNA, Dubai, Qatar, Kuwait, MoonSighting, and UOIF.
- Optional Fajr and Maghrib mosque offsets.
- One-day preview and 1-40-day month solve.
- High-latitude and implausible-window handling.
- Live frontend preview updates when city, method, date, days, or offsets change.
- Month drift reveals where a plan stops fitting before Ramadan begins.

## 6. Patient Application

The React/TypeScript frontend is built with TanStack Start/Router, React Query, Zustand, Tailwind, Radix primitives, and Lucide icons.

### Calibration

- Responsive city and calculation-method selectors.
- Start date and number of fasting days.
- Optional mosque offset controls.
- Live first-night, tightest-night, and month-drift preview.
- Saved local state so a crash or refresh does not discard the patient's setup.

### Medicine search and prescription list

- Search across the curated catalogue and, when deployed, the NHS dm+d cache.
- Exact-product clinical pages with consistent source-backed sections.
- Any search result can be added to the patient's list.
- Patients can record frequency, exact prescription times, minimum spacing, and meal timing for catalogue products that do not have a maintained solver profile.
- Confirmed structured prescription timing creates a case-scoped `PRESCRIPTION_RECORDED` rule. Exact clock times remain reminder facts; HILAL does not silently move them.
- Solver-eligible medicines use reviewed timing constraints and/or explicit prescription-recorded constraints. Catalogue products without a structured timing instruction retain the entered regimen and reminders without pretending a missing rule exists.
- Four one-click demo regimens: clean fit, pharmacist review, impossible London long-fast arithmetic, and an interaction-aware levothyroxine/calcium fit.
- The interaction demo enforces the exact levothyroxine-label requirement to keep calcium salts at least four hours away. The calcium frequency and same-medicine spacing are explicitly recorded prescription facts; HILAL does not infer them from catalogue identity.

### Result workspace

- Clear outcome language for fit, pharmacist review, or no valid timetable.
- Month grid covering every night.
- Selectable day inspector.
- Iftar, eating-window, and suhoor-cutoff timeline.
- Large, readable numbered dose rows designed for older users and mobile screens.
- Nearest feasible reference schedule for an infeasible selected night, clearly labelled as reference rather than a valid plan.
- Minimum-concession explanation in plain language.
- Minimal arithmetic proof for impossible cases.
- Advisory, escalation, prescription provenance, and arithmetic ledger.
- Printable layout.

### Reminders

- Local browser test notification.
- Calendar `.ics` export.
- Patient-entered prescription-time reminders.
- Backend release of pharmacist-reviewed reminder events.
- Reminder release is idempotent and does not accidentally reset an approved review state.
- No doubling, adding, or removing doses.

### Patient-pharmacist communication

- Signed-in patient can send a case to a pharmacy queue.
- Live status tracker: sent, opened, reviewed, decision.
- Private patient/pharmacist conversation attached to the case.
- Patient can see the decision note and named reviewer.
- Reviewed times return to the patient workspace.
- Patient can release reminders after the authority gate is satisfied.

### Nearby pharmacies

- Consent-triggered browser geolocation.
- OpenStreetMap/Overpass pharmacy lookup with distance, address, hours, phone, website, and map link where available.
- Radius choices of 2, 5, and 10 km.
- Location is not written to the patient account or persistent database.
- Results are cached only by rounded search area for five minutes.
- Listings clearly warn that data may be incomplete and the patient should call before travelling.

### Pharmacy Connect - new external handoff

This solves the case where the patient's pharmacy has never adopted HILAL.

- A nearby pharmacy can be selected with **Prepare handoff**, or the patient can enter their usual pharmacy manually.
- Patient enters pharmacy name/email, optional reply details, and optional context.
- Explicit consent is required before a draft is compiled.
- Backend creates a new solver case and a standalone professional email.
- Email includes only the patient display name, recorded medicine names, fasting window, arithmetic result, optional patient context, and any valid times for review.
- Email excludes diagnosis, full medical record, password, and HILAL review token.
- The draft says exactly what HILAL did not do: no diagnosis, dose creation, frequency change, or clinical recommendation.
- The patient can edit details, copy the email, or open it in their default mail app.
- If the n8n provider is configured, a separate second confirmation can deliver the exact reviewed draft.
- HILAL marks the draft sent only after n8n returns a provider receipt; repeated sends are idempotent.
- An audit event `PHARMACY_OUTREACH_DRAFTED` is recorded.
- The response exposes a stable payload for the included n8n confirmation-and-delivery workflow.
- `generative_ai_used` is explicitly `false`. This is a deterministic bounded communication compiler because clinical facts must not be embellished or hallucinated.

## 7. Pharmacist Portal

The pharmacist portal is not a cosmetic alternate screen. Access and decisions are enforced on the server.

### Identity and roles

- Roles: `PATIENT`, `PHARMACIST`, `CLINIC_ADMIN`.
- Pharmacist application captures legal name, jurisdiction, registration number, workplace email, and organisation.
- Supported regulator paths: GPhC, PSNI, and SCFHS.
- Admin decision requires legal-name match, profession match, active registration, workplace-email check, evidence note, and expiry.
- Protected routes require an active verified pharmacist record.
- Demo authentication is disabled unless `HILAL_ENABLE_DEMO_AUTH=1`.
- Synthetic demo professional: **Dr Rayan Al-Anezi**.
- The synthetic record is visibly marked as demonstration-only, has no prescriber authority, and cannot act on non-demo cases.

### Portal workspace

- Professional identity header and authority boundary.
- Overview of assigned reviews and operational state.
- Live inbox for authenticated patient referrals.
- Queue items show patient-friendly case labels and demo story context.
- Exact-product medicine search and clinical information desk inside the pharmacist portal.
- Review workspace exposes source profiles, constraints, schedule, blockers, proof, patient message, and audit provenance.
- Two-way patient messaging.

### Pharmacist decisions

- **Agree:** accepts an already valid unchanged timing plan.
- **Return for prescription review:** sends a required patient-facing explanation.
- **Do not agree:** records that no fasting timetable was agreed.
- **RELAX:** changes only a whitelisted premise for this case and re-runs the solver.
- **SUBSTITUTE:** uses only a pre-approved alternative mapping and re-runs.
- **PRESCRIBE:** manually records times with named responsibility; the solver does not claim original constraints were satisfied.

Only these fields are relaxable: minimum/maximum interval, food gaps, food state, and anchors. `doses_per_day` is not relaxable. Every override requires a reason and named reviewer, never mutates the source profile, and permanently marks the result as non-clean.

The strongest demo is the two-round override:

1. Relax minimum interval from 360 to 270 minutes: still infeasible; a different constraint binds.
2. Relax maximum interval from 600 to 960 minutes: feasible.

This proves the pharmacist changes premises and the arithmetic re-runs honestly. No authority button can make 12 hours fit into 9 without changing and recording an input.

## 8. HILAL Intelligence

The intelligence workspace contains bounded specialist tools. Deterministic safety decisions remain outside generative AI.

### Rx Mirror

- Typed prescription/regimen compiler works now.
- Parses lines into medicine, strength, form, route, prescribed frequency, food instruction, confidence, and source locator.
- Matches exact catalogue candidates.
- Requires explicit user confirmation before any solver profile is used.
- Cannot invent a dose or frequency.
- Photograph extraction is available only when `HILAL_AI_EXTRACT_URL` is configured; otherwise the UI honestly directs the user to typed input.

### Live Rescue

- Parses events such as a late or already-taken dose.
- Records actual administrations as immutable facts.
- Re-solves only the remaining doses.
- Reports `RECOVERED` when a valid remaining timeline exists.
- Reports `NO_VALID_RECOVERY` when it cannot satisfy original reviewed constraints.
- Never doubles a dose or manufactures a recovery.

### Journey Clock Audit

- Compares origin and destination local clocks against actual UTC elapsed time.
- Detects daylight-saving/time-zone clock illusions.
- Reports too soon, too late, valid interval, or information-only when no reviewed interval exists.
- Does not generate a treatment change.

### Clinic Autopilot

- Batch-scans synthetic patient regimens over the whole fast.
- Ranks prescription-review cases and pharmacist-check cases ahead of clean arithmetic.
- Produces concise English and Arabic pharmacist briefs.
- Clean cases remain available but do not dominate the work queue.
- Existing n8n webhook adapter can dispatch the queue only when configured.
- It is deterministic triage, not an autonomous clinical decision-maker.

Resilience Twin and Teach Back were intentionally removed. They are not part of the final product claim.

## 9. Evidence Room and Live Demo Room

### `/evidence`

- Runs the actual backend rather than a static diagram.
- Shows parser output, source/provenance gate, moving window, prescan, month result, timing, and proof.
- Includes an architecture ledger and explicit claim boundaries.
- Gives judges a direct way to distinguish real engines from unconfigured adapters.

### `/showcase`

- One-click reset creates three synthetic backend cases.
- Two role sessions: patient and pharmacist.
- Zero real patient records.
- Three stories:
  1. **Amina:** patient message, pharmacist conversation, and agreed plan.
  2. **Yusuf:** straightforward valid timetable, approval, and reminder release.
  3. **Noor:** bounded authority with one insufficient relaxation and a second binding change.
- Cases appear in the real pharmacist dashboard.
- The presenter can switch roles and demonstrate the complete handoff live.
- Demo professional name is Dr Rayan Al-Anezi.

## 10. Medicine Data Architecture

The data layers are intentionally separate:

1. **NHS dm+d identity catalogue:** broad searchable UK product/concept identity.
2. **SFDA registered-product catalogue:** Saudi identity layer when API access is configured.
3. **Curated exact-product SmPC pages:** manually reviewed display information.
4. **Solver profiles:** small source-controlled set of timing constraints.

### Curated exact-product content

- 80 exact products in `data/medicines.json`.
- Each has a direct eMC SmPC link, route, form, strength, source dates, administration summary, food/fasting context, warnings, and structured sections.
- Standard page sections: uses, how to take, food/fasting, contraindications, warnings, interactions, pregnancy/breastfeeding, side effects, and official documents.
- Missing content is never filled by inference or an LLM.
- These pages are information references, not personal recommendations and not solver authority.

### NHS dm+d

- Importer: `scripts/import_nhs_dmd.py`.
- Uses private `TRUD_API_KEY` or a manually downloaded official archive.
- Previously imported in Replit: 418,471 processed, 418,466 unique searchable records, about 245 MB.
- The generated `data/nhs_dmd.sqlite3` is intentionally ignored by Git.
- Current local PC cache: not loaded (`ready: false`, count 0).
- A new deployment must import the cache if broad NHS search is required.
- dm+d gives identity/codes/hierarchy, not complete clinical guidance or solver rules.

### SFDA

- Importer and cache are implemented.
- Current cache is empty because subscribed endpoint access is not configured.
- Required secrets can include `SFDA_DRUGS_URL`, `SFDA_TOKEN_URL`, consumer credentials or bearer token.
- SFDA registration would still not create clinical or solver eligibility.

## 11. Security and Safety Invariants

1. HILAL never invents a medicine, dose, or prescribed frequency.
2. Catalogue inclusion never bypasses the profile gate.
3. `PHARMACIST_VERIFY` profiles never solve.
4. Synthetic profiles never solve outside demo mode.
5. Demo accounts cannot act on non-demo cases.
6. Pharmacist routes require server-side role and active-verification checks.
7. Review tokens are random, stored by SHA-256 hash for lookup, expire after 72 hours, and are single-use for decisions.
8. Expiry is checked before a decision is applied.
9. n8n cannot approve, relax, prescribe, or otherwise make a clinical decision.
10. Overrides change and record premises; they never override arithmetic.
11. Manual pharmacist times remain permanently marked as human-prescribed.
12. Recorded Live Rescue administrations are immutable.
13. External pharmacy outreach requires patient authentication and explicit sharing consent.
14. Preparing an outreach draft does not send it.
15. Location search is explicit and non-persistent.
16. No missing clinical content is generated.

## 12. API Surface

### Health and evidence

- `GET /`, `/docs`, `/openapi.json`
- `GET /api/evidence/manifest`

### Cases and communication

- `POST /api/case`
- `GET /api/case/{cid}`
- `POST /api/case/{cid}/refer`
- `GET /api/case/{cid}/review-status`
- `GET|POST /api/case/{cid}/conversation`
- `GET /api/case/{cid}/review-result`
- `POST /api/case/{cid}/reminders`
- `GET /api/case/{cid}/audit`
- `POST /api/pharmacy-outreach/draft`

### Pharmacist review and authority

- `GET /api/review/{token}`
- `POST /api/review/{token}/message`
- `POST /api/review/{token}/{approve|revise|reject|select-rescue}`
- `GET /api/relaxable`
- `POST /api/review/{token}/relax`
- `POST /api/review/{token}/prescribe`

### Identity

- `POST /api/auth/register`, `/login`, `/logout`, `/demo-session`
- `GET /api/auth/capabilities`, `/me`
- `POST /api/pharmacist/verification/apply`
- `GET /api/pharmacist/verification`, `/dashboard`
- `GET /api/admin/pharmacists/pending`
- `POST /api/admin/pharmacists/{user_id}/decision`

### Calendar and month

- `GET /api/cities`, `/api/methods`
- `POST /api/calibration/preview`, `/api/month/solve`
- Legacy-compatible `/api/adhan/*` and `/api/month`
- `POST /api/prescan`, `/api/prescan/accept`

### Medicines and pharmacies

- `GET /api/medicines/search`
- `GET /api/medicines/catalogue/status`
- `GET /api/medicines/{medicine_id}`
- `GET /api/medicines/{medicine_id}/clinical`
- `GET /api/profiles`
- `GET /api/pharmacies/nearby`

### Intelligence

- `GET /api/intelligence/status`
- Rx Mirror compile, image compile, manifest read, and confirm routes
- Live Rescue parse/recover routes
- Journey parse/audit routes
- Clinic scan/notify routes

### Demo

- `POST /api/demo/reset`

## 13. Frontend Routes

- `/` fasting calendar calibration
- `/medicines` search, exact product information, prescription list, demo regimens
- `/result` month result, day schedules, proof, reminders, pharmacy communication
- `/login` optional patient account and required pharmacist identity gateway
- `/pharmacist` verified professional portal
- `/review/:token` protected pharmacist case workspace
- `/intelligence` Rx Mirror, Live Rescue, Journey Audit, Clinic Autopilot
- `/evidence` live technical evidence room
- `/showcase` repeatable presenter demo room

The patient experience is responsive and installable as a PWA with manifest, icons, service worker, and mobile bottom navigation. The pharmacist portal is also responsive, although a desktop/tablet viewport is best for complex review work.

## 14. Persistence and Runtime Reality

- Authentication, users, verification applications, sessions, and identity audit are stored in SQLite.
- Solver cases, review tokens, conversation messages, review decisions, reminder state, and outreach drafts are stored in the case SQLite database.
- Patient setup, medicine list, demo selection, and active referral references are persisted in browser storage.
- CORS is open (`*`) for the hackathon browser client with credentials disabled; production must restrict origins.
- No secret is committed. Replit secrets supply private credentials and provider URLs.
- NHS and SFDA generated caches are environment data and remain out of Git.

## 15. Tests and Build Evidence

Current verified state after the interaction and deployment-hardening pass:

- Backend: **192 passed**, one non-failing Starlette `httpx` deprecation warning.
- Frontend production build: passed for client, SSR, and Cloudflare/Nitro output.
- Frontend lint: 0 errors, 7 pre-existing Fast Refresh warnings in shared UI utility files.
- CORS, profile gates, token expiry, role enforcement, conversation ownership, reminder release, override provenance, prescan minimality, medicine catalogues, intelligence tools, demo reset, nearby pharmacy parsing, and external outreach are covered by tests.

## 16. Deployment

### Backend / Replit

Run command:

```bash
uvicorn api.main:app --host 0.0.0.0 --port 8000
```

`.replit` enables demo authentication for the synthetic showcase. A permanent public deployment must be updated to the latest backend commit, then restarted.
Every Replit run and deployment entry uses port `8000`; the public port maps to `80`.

Useful backend environment variables:

- `HILAL_ENABLE_DEMO_AUTH=1` for the synthetic presenter flow only.
- `HILAL_AUTH_DB` optional auth SQLite path.
- `HILAL_AI_EXTRACT_URL`, `HILAL_AI_EXTRACT_KEY` for a governed vision provider.
- `HILAL_N8N_EVENTS_WEBHOOK_URL` for referral, completed-review, and reviewed-reminder notifications.
- `HILAL_N8N_CLINIC_WEBHOOK_URL` for Clinic Autopilot queue dispatch.
- `HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL` for patient-confirmed external pharmacy delivery.
- `HILAL_N8N_WEBHOOK_KEY` shared with all three webhook verification nodes.
- `HILAL_PUBLIC_APP_URL` for absolute patient and professional links in notifications.
- `TRUD_API_KEY` for NHS dm+d import.
- SFDA endpoint and credential variables for the Saudi catalogue.

### Frontend

- Set `VITE_API_BASE` to the permanent public backend URL.
- Build with `npm run build`.
- The frontend repository is connected to Lovable/GitHub and generates Cloudflare/Nitro deployment output.
- Verify public backend CORS and the root health response before recording.

## 17. n8n Delivery Layer

The published `HILAL Rx - Automation gateway` is live in n8n Cloud, and its
sanitized source plus three optional SMTP templates are included in `n8n/`.

The live gateway was expanded on 20 July 2026 to 17 nodes. Its canvas visibly
separates authenticated ingress, five event-specific safety-policy routes, a
shared notification-only audit, idempotent demo outbox persistence, explicit
unsupported-event handling and the hard real-provider gate. All five supported
routes plus the fallback passed n8n test executions after publication.
They add delivery and orchestration, not authority. The workflow source, live
URL, required Replit Secrets and judged demo sequence are documented in
`n8n/README.md`.

The live gateway accepts all five bounded event types through one production
webhook. It authenticates the request, validates the authority envelope,
rejects unknown or incomplete events, requires explicit patient confirmation
for external-pharmacy drafts, and upserts demo receipts by idempotency key into
the `HILAL Demo Notification Outbox` Data Table. Repeated demo events therefore
update one receipt rather than spamming duplicate messages.

Included workflows:

1. **HILAL pharmacy queue notification:** receive Clinic Autopilot payload, send a pharmacy inbox email/Teams/Slack notification, and return delivery status.
2. **Patient referral delivery:** when a patient sends an in-app case, deliver the existing expiring review link to the assigned pharmacy. Do not open or decide the case.
3. **External Pharmacy Connect:** receive the bounded draft only after a second explicit patient confirmation, send it to the chosen address, record provider message ID/time, and update handoff delivery status.
4. **Reviewed reminder delivery:** after backend approval/reminder gate, send calendar/reminder events through the selected channel.
5. **Follow-up/status notification:** tell the patient when the pharmacist opens or completes a review, without exposing clinical details in a notification preview.

n8n must never:

- approve or reject;
- alter constraints;
- create or change doses/frequencies;
- mark a professional verified;
- bypass token expiry or role checks;
- send an external pharmacy email without patient confirmation.

`GET /api/automation/status` reports configuration without exposing secret URLs or keys. Lifecycle webhooks carry an explicit notification-only authority envelope. External pharmacy delivery also requires the patient-confirmed event, sends the exact reviewed draft, returns a receipt, and is idempotent.

## 18. Honest Limitations / Do Not Overclaim

- This is a hackathon demonstrator, not a regulated medical device or production clinical service.
- There are zero independently pharmacist-`VERIFIED` solver profiles today.
- `SOURCE_REVIEWED` means exact-product label facts were reviewed, not pharmacist countersignature.
- `PRESCRIPTION_RECORDED` means structured timing facts were copied from a current prescription or dispensing label and patient-confirmed; it is not an independent clinical verification.
- The synthetic Dr Rayan Al-Anezi identity is a demo role, not a claimed real registration.
- Cases and reviews use local SQLite persistence; production still needs a managed encrypted database, retention policy, backups, and migration controls.
- The broad NHS cache is not currently loaded on the local PC and is not stored in Git.
- SFDA catalogue access is not configured.
- Photo extraction is not live unless the external vision provider is configured.
- n8n judged-demo delivery is live through the published Data Table outbox. Non-demo email/SMS delivery deliberately returns HTTP 503 until a real provider credential is attached; HILAL does not manufacture a send receipt.
- Pharmacy Connect never sends silently. It requires consent to draft and a separate confirmation to send.
- Nearby pharmacy data depends on OpenStreetMap completeness.
- Real deployment still needs clinical governance, privacy impact assessment, restricted CORS, rate limiting, monitoring, encryption/key management, retention policy, and independent pharmacist signoff.

## 19. Suggested Judge Demo

1. Open `/showcase` and create the three live synthetic cases.
2. Show patient Amina sending context and the live pharmacy status tracker.
3. Switch to Dr Rayan Al-Anezi in the pharmacist portal, open Amina, message back, and agree the plan.
4. Return to the patient and release reviewed reminders/calendar.
5. Show Noor's first relaxation still failing, then the second premise making the arithmetic feasible with permanent provenance.
6. Open a tight/impossible patient result, use nearby pharmacy search, select **Prepare handoff**, and generate the bounded external email. Emphasise that no AI invented clinical text and no email was sent without the patient.
7. Show Live Rescue with one recoverable and one unrecoverable event.
8. End in `/evidence` with the live engine ledger and safety boundaries.

## 20. One-Line Pitch

Other apps remind patients when to take medicine. HILAL proves whether the existing regimen can fit across every night of the fast, connects difficult cases to a pharmacist, and records exactly what a human changes when the original arithmetic cannot fit.

## 21. Core Files

Backend:

- `core/solve.py` constraint engine
- `core/prescan.py` whole-fast minimum requirement analysis
- `core/adhan.py`, `core/calendar.py`, `core/drift.py` fasting windows
- `core/profiles.py` provenance and solver gate
- `core/override.py` pharmacist authority
- `core/auth.py` identity and verification store
- `core/rx_mirror.py`, `core/rescue.py`, `core/journey.py`, `core/clinic.py` intelligence engines
- `api/main.py` core case/review state machine
- `api/auth_routes.py`, `api/override_routes.py`, `api/intelligence_routes.py`
- `api/medicine_routes.py`, `api/pharmacy_routes.py`, `api/outreach_routes.py`
- `data/medicines.json`, `data/profiles/`, `data/fixtures/`

Frontend:

- `src/routes/index.tsx`, `medicines.tsx`, `result.tsx`
- `src/routes/login.tsx`, `pharmacist.tsx`, `review.$token.tsx`
- `src/routes/intelligence.tsx`, `evidence.tsx`, `showcase.tsx`
- `src/components/NearbyPharmacies.tsx`, `PharmacyHandoff.tsx`
- `src/components/intelligence/advanced-panels.tsx`
- `src/lib/api.ts`, `src/store.ts`, `src/auth-store.ts`

This is the version Claude should reason from. Preserve the safety invariants before extending features.
