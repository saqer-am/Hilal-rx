# HILAL Rx - Kanz Submission Control Pack

This is the single source of truth for the written submission, screenshots, demo video, and competency claims. Update it when the deployed build changes. Do not submit a claim that the live app or repository cannot prove.

## 1. Submission Inputs

### Identity - owner action required

- Full legal/preferred name: `[ADD]`
- City: `[ADD]`
- LinkedIn URL: `[ADD]`
- Professional headshot: `[ADD A REAL PHOTO]`

### Resume - owner action required

- Upload the current PDF used for the application.
- Make sure the name and dates match LinkedIn.
- Remove skills that cannot be evidenced or accept that Kanz will mark them `Claimed` rather than `Verified/Applied`.

### Project media - exact assets to produce

1. Hero image: a real browser screenshot of `/evidence` after the London arithmetic-collision run completes.
2. Screenshot one: the 30-night result showing `0/30`, the minimal blocking set, and the arithmetic proof.
3. Screenshot two: the verified pharmacist portal showing identity status and Clinic Autopilot's ranked queue.
4. Demo video: use the sequence in `DEMO_VIDEO_SCRIPT.md`.
5. Optional YouTube link: upload the same unedited demo at readable 1080p.

Do not use an AI-generated concept image. Do not place a fake phone frame around the screenshots. Crop only browser chrome or private information.

## 2. Project Story - Ready To Paste

### The problem

Ramadan medication advice is usually reduced to reminders around iftar and suhoor. That misses the harder question: can the prescribed regimen actually fit between the moving Maghrib and Fajr boundaries on every day of the fast? A schedule that works on day one can fail later as the eating window changes. Patients and pharmacists need to see that collision before the fast, not discover it at 4am.

### The solution

HILAL Rx is a fasting-aware medication-timing demonstrator. It preserves the prescriber's regimen, calculates each night's non-fasting window, and uses constraint optimisation to test whether all administrations can fit. If they can, it shows the proposed times with a standing pharmacist advisory. If they cannot, it returns the smallest blocking constraint set and a plain arithmetic proof. Tight or impossible cases are routed into a separate, identity-gated pharmacist workspace. HILAL never chooses a medicine, invents a dose, or quietly changes a prescription.

### How it was built

The backend is a Python FastAPI service. An offline astronomical engine calculates Ramadan windows from user-selected city, method, and mosque offsets. OR-Tools CP-SAT schedules times against source-backed route, interval, food, and anchor constraints. Assumption literals and deletion-based minimisation identify a minimal infeasible set. A whole-fast prescan binary-searches the minimum premise change required to cover every day, but leaves clinical acceptability to a named pharmacist. Source provenance, expiring review tokens, immutable override records, and role checks are enforced server-side.

The React/TypeScript frontend exposes separate patient and pharmacist workspaces. Rx Mirror compiles entered regimen text into an auditable manifest and requires explicit confirmation before a solver profile can be used. National medicine identity search is separated from the smaller source-reviewed clinical/solver layer. A public evidence room runs the parser, provenance gate, moving-window engine, prescan, and month solver live, recording the real response time and output from each stage.

### Who benefits

The immediate users are people who fast during Ramadan while taking prescribed medicines and the community or hospital pharmacists who review difficult timing cases. The broader benefit is operational: clean cases do not consume pharmacist time, while review-required and impossible regimens are identified and prioritised before the fast.

### Future vision

The next production steps are independent pharmacist countersignature of timing profiles, direct regulator-backed professional verification, consent and privacy controls, stable clinical hosting, and a governed vision provider for prescription-image extraction. The product architecture already separates probabilistic extraction from deterministic safety decisions, so a future model can assist intake without gaining authority to dose, approve, or override.

## 3. One-Line Pitch

Other apps remind you when to take medicine. HILAL proves whether the prescribed regimen can fit inside every night of the fast, and records exactly what a pharmacist changes when it cannot.

## 4. Rubric Evidence Map

### Originality - 20%

**Claim:** HILAL treats the changing iftar-to-fajr window as a month-long constraint problem rather than a fixed reminder problem.

**Show:** Change city or calculation method, then run the 30-night evidence case. Show the first failure/tightest day distinction and the arithmetic proof.

**Do not claim:** that HILAL is the first Ramadan medication app, that it diagnoses, or that its schedules are clinically validated.

### Technical Depth - 30%

**Evidence to show:**

- FastAPI APIs with server-side provenance, token-expiry, role, override, and reminder gates.
- OR-Tools CP-SAT, cross-midnight time normalisation, assumption literals, and minimal infeasible-set extraction.
- Whole-month drift calculation and binary-search minimality, including the one-minute-below test.
- Separate NHS dm+d identity catalogue, curated exact-product clinical pages, and solver profiles.
- React/TypeScript patient flow, intelligence workspace, and pharmacist portal.
- Automated backend suite and production frontend build.

**Do not claim:** RAG, model training, autonomous clinical agents, or production security certification.

### Impact - 30%

**Claim:** HILAL moves medication timing review before Ramadan and turns a 30-night manual check into one auditable scan.

**Show:** clean cases remain immediate; gliclazide is escalated because a real human decision exists; cefalexin produces a hard arithmetic collision; Clinic Autopilot ranks only non-clean work for pharmacists.

**Do not claim:** measured patient outcomes, NHS/SFDA adoption, or regulatory approval.

### Presentation - 20%

**Show one story only:** prescription/regimen -> calibrated month -> live solver trace -> proof -> pharmacist authority.

Use real screenshots, readable zoom, visible mouse actions, and live API timings. Keep source tiers visible. End with the claim boundary: times only, no dose invention, no silent override.

## 5. Competency Passport Evidence

| Skill | Honest status | Direct evidence |
|---|---|---|
| Python | Verified/Applied | FastAPI routes and deterministic domain engines in `api/` and `core/` |
| TypeScript / React | Verified/Applied | TanStack Router frontend, typed API contracts, responsive patient and pharmacist workspaces |
| Constraint optimisation | Verified/Applied | OR-Tools CP-SAT scheduling and feasibility in `core/solve.py` |
| Algorithm design | Verified/Applied | Minimal blocker extraction, binary-search minimum concession, month drift and ranking |
| SQL / data engineering | Verified/Applied | SQLite auth store plus NHS dm+d catalogue import/search cache |
| API design | Verified/Applied | Versioned schemas, CORS, auth dependencies, safety-gated actions |
| Authentication / RBAC | Verified/Applied | Patient, pharmacist and clinic-admin roles; professional verification state; protected authority routes |
| Healthcare workflow design | Verified/Applied | Prescriber input boundary, pharmacist review, provenance, overrides and escalation |
| Clinical validation | Claimed only / not complete | Source review exists; independent pharmacist countersignature and governance are still required |
| Computer vision | Claimed only unless configured and filmed | The adapter exists, but no model ran unless `HILAL_AI_EXTRACT_URL` is configured |
| Agentic AI | Do not claim as an LLM agent | Clinic Autopilot is deterministic workflow orchestration and risk prioritisation |
| RAG | Do not claim | Not implemented |
| n8n automation | Published demo gateway | One authenticated gateway handles five bounded events, records idempotent demo receipts, and explicitly has no clinical authority |

## 6. Current Evidence State

- 12 solver profile records.
- 6 `SOURCE_REVIEWED` and production-solver-eligible profiles.
- 0 pharmacist-`VERIFIED` profiles.
- 81 manually curated exact-product clinical cards.
- NHS dm+d cache supports large-scale UK product identity search when the generated deployment cache is present.
- Published n8n Cloud workflow `NZTojuAvETfiGbm2` accepts five notification-only event types and writes judged-demo receipts to the HILAL Demo Notification Outbox.
- 192 backend tests pass; strict frontend TypeScript, lint, and production builds pass.
- Source review is not pharmacist verification.
- The system is a hackathon demonstrator, not a production medical device or patient-instruction service.

## 7. Submission-Day Checklist

- [ ] Deploy backend commit containing `/api/evidence/manifest`.
- [ ] Deploy frontend commit containing `/evidence`.
- [ ] Set `VITE_API_BASE` to the stable public backend URL.
- [ ] Confirm CORS from the public frontend origin.
- [ ] Open `/evidence`, run all three scenarios, and confirm expected statuses.
- [ ] Confirm the public medicine catalogue count before stating it in the video.
- [ ] Decide whether a real vision provider will be configured. If not, remove all vision-AI claims.
- [ ] Add the three published gateway URLs and shared key from `.env.example` to deployment secrets, restart the API, and confirm all three booleans at `/api/automation/status` are `true`.
- [ ] Film one `demo_mode: true` execution arriving in the n8n Data Table. Do not claim real email/SMS delivery; the production branch intentionally returns `503` until a real provider credential is attached.
- [ ] Record only synthetic demo patients and prescriptions.
- [ ] Run the full backend tests and frontend build immediately before recording.
- [ ] Capture the two screenshots from the same deployed version shown in the video.
- [ ] Add identity, resume, LinkedIn, headshot, and final media.

## 8. Claims That Must Stay Out

- “Clinically verified” when referring to `SOURCE_REVIEWED` profiles.
- “AI read this prescription” when the typed bounded compiler was used.
- “The app recommends or changes a dose.”
- “Approved by NHS, MHRA, SFDA, GPhC, or a pharmacist.”
- “Production ready,” “medical device,” or “safe for unsupervised patient use.”
- “418,466 products have full clinical information.” The NHS records are identity records, not full clinical cards.
- “Clinic notifications were sent” unless the webhook is configured and the dispatch response is shown.
