# HILAL Rx - Complete Current-State Handoff for Claude

**Snapshot date:** 17 July 2026
**Local project:** `C:\Users\Saqer\OneDrive\Kanz_Project_Hilal`
**Repository state:** this handoff documents the 80-product curated clinical-information implementation in the current source tree.
**Important deployment state:** the generated NHS SQLite cache is deliberately excluded from Git. Replit must pull the commit containing this handoff to receive the 80-product source code, while retaining or rebuilding its environment-specific NHS cache.

## 1. Product Definition

HILAL Rx is a safety-gated, deterministic Ramadan medication-timing backend. It calculates the eating window from Maghrib/iftar to Fajr/suhoor, checks whether a prescribed frequency and set of timing constraints can fit, produces a proposed schedule when mathematically feasible, and produces a minimal blocking set plus arithmetic proof when infeasible. It schedules **times only**. It never diagnoses, selects a medicine, invents a dose, or silently changes a prescription.

It is currently a FastAPI backend/demonstrator, not a finished patient-facing application. Swagger is available at `/docs`.

## 2. Deterministic Solver

- `core/window.py`: represents all times as minutes from iftar, so crossing midnight is safe and arithmetic remains simple.
- `core/profiles.py`: typed medicine timing profiles and the mandatory server-side verification gate.
- `core/solve.py`: OR-Tools CP-SAT model for dose placement, feasibility, soft preferences and schedule construction.
- `core/proof.py`: human-readable arithmetic explanations for infeasibility.
- Constraints supported: doses per day, minimum and maximum interval, with-food/empty-stomach/any food state, minimum gap before or after food, forced iftar/suhoor anchor, preferred early/late window, pairwise spacing conflicts, fasting hazards and narrow-therapeutic-index escalation.
- Infeasible solves use assumption literals and deletion-based minimisation to return a minimal blocking constraint set rather than a generic failure.
- Solver results are always `DRAFT`; the solver itself never returns `APPROVED`.

## 3. Verification Status and Non-Negotiable Gate

Profile statuses are `VERIFIED`, `SOURCE_REVIEWED`, `PHARMACIST_VERIFY`, and `DEMO_SYNTHETIC`.

- Production mode accepts `SOURCE_REVIEWED` label constraints and higher-tier `VERIFIED` profiles. `SOURCE_REVIEWED` means exact-product SmPC facts were reviewed, not that a pharmacist countersigned them.
- Demo mode additionally accepts `DEMO_SYNTHETIC` and stamps every output: `DEMONSTRATION ONLY - synthetic constraint values, not clinically verified. Not for patient use.`
- `PHARMACIST_VERIFY` never solves, even in demo mode.
- Current profile database: 10 profiles total; 4 `SOURCE_REVIEWED`, 4 `DEMO_SYNTHETIC`, 2 `PHARMACIST_VERIFY`, and **0 pharmacist-`VERIFIED`**.
- The four source-reviewed profiles are `atorvastatin_20_od`, `cefalexin_500_q8h`, `gliclazide_mr_od`, and `metformin_500_bd`. They are eligible because their label-derived constraints have exact-product provenance, but they remain visibly not pharmacist-countersigned.
- The synthetic profiles are `demo_od_rescue`, `demo_tds_oral`, `demo_tds_tight`, and `omeprazole_20_od`. `amlodipine_5_od_source_candidate` and `unverified_example` remain blocked as `PHARMACIST_VERIFY`.
- This is an honest hackathon safety model, not authority to issue unsupervised patient instructions. Independent pharmacist verification remains the next governance tier.

## 4. Case and Pharmacist Review Workflow

1. `POST /api/case` receives city, iftar, suhoor end, solver profile IDs and demo mode.
2. The solver runs only after the profile gate. Unknown or unverified profiles are refused.
3. The patient receives feasibility, blockers, proof and escalation information, but `schedule` is hidden while unapproved.
4. `POST /api/case/{cid}/refer` creates a cryptographically random review token, stores only its SHA-256 hash, sets a 72-hour expiry and changes status to `PHARMACIST_REVIEW_REQUIRED`.
5. `GET /api/review/{token}` lets the reviewer see the complete proposed schedule.
6. `POST /api/review/{token}/{decision}` supports `approve`, `revise`, `reject`, and `select-rescue`.
7. Expiry is checked before any decision is applied. Invalid, malformed, expired and consumed tokens return 403. Decision tokens are single-use.
8. Rescue substitution is restricted to the pre-approved `RESCUES` mapping; nothing is generated dynamically.
9. Every action is appended to the case audit trail with timestamp, actor, action and detail.
10. There is no auto-approval path. n8n is expected only to deliver the review link, but n8n is not configured yet.

Current limitation: `CASES` and `TOKENS` are in-memory dictionaries. Restarting the API deletes cases, review links and audit records. Pharmacist identity is currently a submitted name plus possession of the review token; full authentication and roles are not implemented.

## 5. Pharmacist Authority / Overrides

Implemented in `core/override.py` and `api/override_routes.py`.

- `RELAX`: changes a whitelisted premise for one patient and re-runs the solver. A relaxation cannot force approval; if another constraint still binds, the case remains infeasible and returns the new blocker.
- `SUBSTITUTE`: selects a pre-approved alternative and re-runs the solver through the generic review decision endpoint.
- `PRESCRIBE`: the pharmacist hand-sets times, states a reason and takes responsibility; the solver does not claim those times satisfy the original constraints.
- Relaxable fields only: `min_interval_min`, `max_interval_min`, `min_gap_after_food_min`, `min_gap_before_food_min`, `food_state`, `forced_anchor`.
- `doses_per_day` and all non-whitelisted fields cannot be relaxed.
- Every override requires a named pharmacist and reason, records old value, new value and timestamp, and never mutates the verified profile on disk.
- Overrides cannot bypass the profile verification gate and cannot create a dose.
- Provenance statuses: `APPROVED` (`clean: true`), `APPROVED_WITH_OVERRIDE` (`clean: false`), and `PHARMACIST_PRESCRIBED` (`clean: false`). Every non-clean schedule carries a permanent banner and change list.

## 6. Reminder Boundary and New Prescription Decision

Current code releases reminder-event JSON only when a case status is `APPROVED`, `APPROVED_WITH_OVERRIDE`, or `PHARMACIST_PRESCRIBED`. It then sets `CALENDAR_REMINDERS_CREATED`. It does not yet insert events into Apple/Google Calendar.

Product decision made after the current implementation: there must be a second safe route called conceptually `PRESCRIPTION_MIRRORED`. If a valid existing prescription already states the medicine, dose, frequency and exact times, HILAL may reproduce those instructions as reminders without a second pharmacist approval because it performs no optimisation or retiming. Any HILAL-generated Ramadan timing, spacing, formulation or premise change still requires review. This prescription-mirroring workflow is **not implemented yet**; do not claim that it is.

## 7. Offline Adhan and Month Engine

- `core/adhan.py` uses `adhanpy`; no live prayer-time service is required during the demo.
- 22 bundled cities: Riyadh, Makkah, Madinah, Jeddah, Dammam, Dubai, Abu Dhabi, Doha, Kuwait City, Manama, Muscat, Cairo, Amman, Istanbul, London, Birmingham, Manchester, Leicester, Paris, Stockholm, New York and Kuala Lumpur.
- 10 calculation methods: UmmAlQura, MWL, Egyptian, Karachi, ISNA, Dubai, Qatar, Kuwait, MoonSighting and UOIF.
- Supports per-user Fajr and Maghrib offsets, generally constrained to -60 to +60 minutes, plus custom latitude/longitude/timezone where exposed by the request model.
- Rejects implausible windows.
- Computes one-day prayer/eating windows and 1-40-day calendars.
- Solves every day independently so drift can reveal the first day a regimen stops fitting.
- Both the original `/api/adhan/*` and newer calendar-router endpoint families remain mounted.

## 8. Pre-Ramadan Consultation / Prescan

Implemented in `core/prescan.py` and `api/prescan_routes.py`.

- `POST /api/prescan` solves the complete fast.
- Reports feasible-day count, first failure day/date, tightest day/window, blocking fields, and whether the problem is resolvable by permitted relaxations.
- Binary-searches the minimum relaxation required for each blocking field to make **every** day feasible.
- The binding day is the tightest day, not necessarily the first failure.
- The reported value is tested for minimality by subtracting one minute and asserting the month fails.
- Output explicitly states that arithmetic requirements are not clinical recommendations.
- `POST /api/prescan/accept` requires pharmacist name and reason, applies the minimum requirements once, re-solves the month and returns permanent override provenance plus a per-day calendar.

## 9. Medicine Search Architecture

There are deliberately separate data layers:

1. NHS dm+d: broad product identity/search.
2. SFDA registered-product cache: Saudi product identity/search when credentials become available.
3. Curated exact-product SmPC cards: reviewed display content.
4. Solver profiles: small, independent, pharmacist-verified timing rules.

Being present in NHS dm+d, SFDA or the curated catalogue never makes a product solver-eligible. Eligibility comes only from a separately encoded timing profile whose status is `SOURCE_REVIEWED` or `VERIFIED`; unsourced and catalogue-only products remain blocked.

`GET /api/medicines/search?q=...&catalogue=all|curated|nhs|sfda&limit=...` searches curated first and then available national caches. Search supports generic names, display names, aliases and brands. Every result visibly exposes source, verification state, solver-profile state and `solver_eligible`.

`GET /api/medicines/{id}` returns the display card and embeds its clinical page. `GET /api/medicines/{id}/clinical` returns one stable frontend schema. `GET /api/medicines/catalogue/status` reports curated/NHS/SFDA readiness and counts.

## 10. Curated Exact-Product Clinical Pages

Local `data/medicines.json` contains 80 manually reviewed exact products. Every card has an exact direct eMC SmPC URL, review date, document update date, route, form, strength, aliases/brands, administration text, label context, food/fasting guidance, warnings and five explicit clinical content groups.

The frontend page always exposes eight sections: Uses (SmPC 4.1), How to take it (4.2), Food and fasting (4.2), Do not take if (4.3), Warnings (4.4), Interactions (4.5), Pregnancy and breast-feeding (4.6), and Possible side effects (4.8), plus Official Documents and MHRA/eMC lookup links.

All 80 curated products currently return `COMPLETE`, 8/8 `SOURCE_BACKED_SUMMARY`, and `EXACT_PRODUCT_SOURCE_LINKED`. Missing national-catalogue matches return the same page shape with empty content, `SOURCE_MATCH_REQUIRED`, and official search links. HILAL never fills missing sections by inference or LLM generation.

The 80 products are:

1. Cefalexin 500 mg capsules; 2. Amoxicillin 500 mg capsules; 3. Flucloxacillin 500 mg capsules; 4. Metformin 500 mg tablets; 5. Gliclazide MR 30 mg tablets; 6. Atorvastatin 20 mg tablets; 7. Omeprazole 20 mg capsules; 8. Levothyroxine 100 microgram tablets; 9. Alendronic acid 70 mg tablets; 10. Warfarin 5 mg tablets.
11. Paracetamol 500 mg tablets; 12. Ibuprofen 200 mg tablets; 13. Amlodipine 5 mg tablets; 14. Ramipril 5 mg capsules; 15. Aspirin 75 mg gastro-resistant tablets; 16. Apixaban 5 mg tablets; 17. Sertraline 50 mg tablets; 18. Doxycycline 100 mg capsules; 19. Co-amoxiclav 500/125 mg tablets; 20. Azithromycin 250 mg tablets.
21. Lansoprazole 30 mg capsules; 22. Simvastatin 20 mg tablets; 23. Clopidogrel 75 mg tablets; 24. Bisoprolol 5 mg tablets; 25. Rivaroxaban 20 mg tablets; 26. Losartan 50 mg tablets; 27. Citalopram 20 mg tablets; 28. Prednisolone 5 mg tablets; 29. Nitrofurantoin 100 mg prolonged-release capsules; 30. Clarithromycin 500 mg tablets.
31. Metronidazole 400 mg tablets; 32. Ciprofloxacin 500 mg tablets; 33. Furosemide 40 mg tablets; 34. Natrilix SR/indapamide 1.5 mg tablets; 35. Dapagliflozin 10 mg tablets; 36. Empagliflozin 10 mg tablets; 37. Sitagliptin 100 mg tablets; 38. Fluoxetine 20 mg capsules; 39. Mirtazapine 15 mg tablets; 40. Venlafaxine XL 75 mg capsules.
41. Naproxen 500 mg tablets; 42. Codeine phosphate 30 mg tablets; 43. Tramadol 50 mg capsules; 44. Gabapentin 300 mg capsules; 45. Pregabalin 75 mg capsules; 46. Ventolin Evohaler 100 micrograms; 47. Montelukast 10 mg tablets; 48. Qvar MDI 100 micrograms.
49. Lisinopril 10 mg tablets; 50. Aldactone/spironolactone 25 mg tablets; 51. Candesartan cilexetil 8 mg tablets; 52. Lixiana/edoxaban 60 mg tablets; 53. Phenoxymethylpenicillin 250 mg tablets; 54. Clindamycin 150 mg capsules; 55. Pantoprazole 40 mg gastro-resistant tablets; 56. Escitalopram 10 mg tablets; 57. Lamictal/lamotrigine 100 mg tablets; 58. Tegretol/carbamazepine 200 mg tablets; 59. Epilim Chrono 500 mg controlled-release tablets; 60. Cetirizine 10 mg tablets; 61. Propranolol 40 mg tablets; 62. Keppra/levetiracetam 500 mg tablets.
63. Glucophage SR/metformin 500 mg prolonged-release tablets; 64. Gliclazide 80 mg conventional-release tablets; 65. Doxadura XL/doxazosin 4 mg prolonged-release tablets; 66. Famotidine 40 mg film-coated tablets; 67. Loratadine 10 mg tablets; 68. Histallay/fexofenadine 120 mg film-coated tablets; 69. Duloxetine 60 mg gastro-resistant capsules; 70. Amitriptyline 10 mg film-coated tablets; 71. Pradaxa/dabigatran 150 mg hard capsules.
72. Methotrexate 2.5 mg tablets; 73. Rybelsus/semaglutide 7 mg tablets; 74. CellCept/mycophenolate mofetil 500 mg film-coated tablets; 75. Advagraf/tacrolimus 1 mg prolonged-release capsules; 76. Madopar/levodopa-benserazide 100 mg/25 mg hard capsules; 77. Brancico XL/quetiapine 300 mg prolonged-release tablets; 78. Ferrous sulfate 200 mg film-coated tablets; 79. Allopurinol 100 mg tablets; 80. Azathioprine 50 mg film-coated tablets.

These are reference summaries, not personal recommendations and not pharmacist-signed solver rules.

## 11. NHS dm+d Catalogue

- `scripts/import_nhs_dmd.py` downloads the latest NHSBSA dm+d TRUD item 24 release using `TRUD_API_KEY`, or accepts a manually downloaded official ZIP via `--archive`.
- It creates `data/nhs_dmd.sqlite3`, an indexed offline cache intentionally excluded from Git because it is large.
- The Replit import previously processed 418,471 records and produced 418,466 unique searchable records (approximately 245 MB), spanning VTM, VMP, VMPP, AMP and AMPP concepts.
- dm+d provides identity, codes, product hierarchy, supplier/pack data and related metadata. It does **not** provide HILAL-ready dose, food, warning, indication, side-effect or timing rules.
- The local PC currently reports NHS cache `ready: false, count: 0`; the 418,466-record cache exists only in the Replit environment if that generated file has been retained.
- The generated database is not pushed by Git, so every new deployment must run the importer once.

## 12. SFDA Catalogue

- `scripts/import_sfda_medicines.py` and `core/sfda_catalog.py` are implemented.
- Secrets expected: `SFDA_DRUGS_URL`, `SFDA_TOKEN_URL`, `SFDA_CONSUMER_KEY`, `SFDA_CONSUMER_SECRET`.
- Secrets must stay in Replit Secrets and never be committed.
- The current SFDA cache is empty (`ready: false, count: 0`) because subscribed endpoint access has not been obtained/configured.
- As with NHS dm+d, SFDA registration identity would not create clinical content or solver eligibility.

## 13. Demo Fixtures

- Fixtures are offline JSON in `data/fixtures`; the demo never depends on a prayer API.
- Patient 1: feasible metformin + atorvastatin + omeprazole case.
- Patient 2: feasible but clinically sensitive case adding gliclazide MR; hypoglycaemia hazard escalates to pharmacist review.
- Patient 3: provably infeasible case adding `demo_tds_oral`; minimal blocker and arithmetic proof, then pharmacist-selected once-daily rescue makes it feasible.
- Patient 4: Riyadh Ramadan 2027 drift case with `demo_tds_tight`; feasible days 1-14 and first failure on day 15 as the window changes.
- `long_fast_stress` is a London fixture with a 15-hour fast and 9-hour eating window.
- Important weakness: Patient 3 is still wired to a synthetic TDS medicine on the Riyadh fixture. It has not been rebuilt around a real pharmacist-verified TDS antibiotic and London window. Do not describe the money-shot medicine as clinically verified.
- `/demo/patient-N` convenience endpoints were discussed earlier but are not present in the current API.

## 14. Complete API Surface

- Health/docs: `GET /`, `GET /docs`, `GET /openapi.json`.
- Cases: `POST /api/case`, `GET /api/case/{cid}`, `POST /api/case/{cid}/refer`, `POST /api/case/{cid}/reminders`, `GET /api/case/{cid}/audit`.
- Review: `GET /api/review/{token}`, `POST /api/review/{token}/{decision}`, `POST /api/review/{token}/relax`, `POST /api/review/{token}/prescribe`.
- Profiles/authority: `GET /api/profiles`, `GET /api/relaxable`.
- Adhan/month original endpoints: `GET /api/adhan/cities`, `GET /api/adhan/methods`, `POST /api/adhan/day`, `POST /api/month`.
- Calendar router: `GET /api/cities`, `GET /api/methods`, `POST /api/calibration/preview`, `POST /api/month/solve`.
- Prescan: `POST /api/prescan`, `POST /api/prescan/accept`.
- Medicine catalogue: `GET /api/medicines/search`, `GET /api/medicines/catalogue/status`, `GET /api/medicines/{id}`, `GET /api/medicines/{id}/clinical`.

## 15. Tests and Runtime

- Local full suite: **151 passed**, one non-failing Starlette `httpx` deprecation warning.
- Test modules: solver, server-side gates, adhan/month drift, pharmacist overrides, prescan/minimality, medicine search, exact clinical page shape, NHS cache/import behavior and SFDA cache/import behavior.
- When the local API is running at `http://127.0.0.1:8000`, `/api/medicines/catalogue/status` reports 80 curated products.
- `.replit` correctly runs `uvicorn api.main:app --host 0.0.0.0 --port 8000`; deployment uses the same command.
- Requirements include OR-Tools, FastAPI, Uvicorn, Pydantic 2, pytest, httpx and adhanpy.

## 16. Repository Contents for This Release

The 80-product clinical-information release includes the curated catalogue, exact-product clinical pages, catalogue/search endpoints, validation tests and this handoff.

The generated `data/nhs_dmd.sqlite3` database must remain uncommitted. It is ignored because it is a large, environment-specific, reproducible weekly data artefact.

## 17. Not Implemented / Do Not Overclaim

- No polished Lovable frontend or patient/pharmacist user interface.
- No persistent database for cases, tokens, approvals, overrides or audit history.
- No real authentication, role-based access, prescriber verification or pharmacist identity verification.
- No n8n email workflow yet; refer only returns the review URL.
- No real calendar-provider insertion; reminders endpoint returns JSON events only.
- No prescription upload, OCR, NHS prescription integration or `PRESCRIPTION_MIRRORED` route.
- No eMC/Datapharm bulk API access. Clinical coverage beyond 80 products remains manual unless access/licensing is obtained.
- No populated SFDA catalogue.
- No production-ready `VERIFIED` solver profiles and therefore no real patient schedule generation.
- No production persistence, encryption/key management, monitoring, rate limiting, consent flow, privacy implementation or clinical governance deployment package.
- No automatic mapping from 418,466 NHS identities to exact SmPCs or solver profiles.

## 18. Recommended Immediate Order

1. Pull the latest `main` in Replit, run the full test suite there, and confirm `/api/medicines/catalogue/status` reports 80 curated products without committing the generated NHS SQLite cache.
2. Build the Lovable UI against the stable API schemas, clearly separating NHS identity results, curated clinical pages and solver eligibility.
3. Implement persistent storage and real pharmacist authentication before presenting the token workflow as production-ready.
4. Implement `PRESCRIPTION_MIRRORED` as a separate no-optimisation reminder path with source/audit provenance; never use it to bypass review for Ramadan retiming.
5. Obtain pharmacist sign-off for real timing profiles. Until at least one profile is genuinely `VERIFIED`, keep every solver output demo-only.
6. Replace the synthetic Patient 3 story only after a real TDS product constraint has been sourced and pharmacist-verified; use arithmetic, not a contested clinical assumption, as the infeasibility proof.
7. Connect n8n email and an actual calendar provider after persistence and authority paths are correct.

## 19. Core Safety Invariants Claude Must Preserve

1. Do not allow catalogue content to enter the solver automatically.
2. Do not mark a profile `VERIFIED` without named human sign-off and source provenance.
3. Never expose HILAL-generated actionable times to a patient before the applicable authority path is satisfied.
4. Never invent or modify a dose.
5. Never claim an override beat the arithmetic; it changed a premise or records a human-prescribed exception.
6. Never fill missing clinical sections by guessing, scraping without permission, or LLM generation.
7. Never merge information from different strengths, formulations, manufacturers or exact products.
8. Never let n8n or any automation approve a clinical schedule.
9. Keep token expiry checks before decisions and keep decision tokens single-use.
10. Preserve explicit provenance and `clean: false` forever for overridden or hand-prescribed schedules.
