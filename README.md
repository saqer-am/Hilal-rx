# HILAL Rx (v2.0)

**Deterministic Constraint-Programming Engine for Fasting-Aware Medication Scheduling**

[![CI](https://github.com/saqer-am/Hilal-rx/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/saqer-am/Hilal-rx/actions/workflows/ci.yml)
[![Backend tests](https://img.shields.io/badge/pytest-217%20passed-146c53?style=flat-square)](#testing)
[![Solver](https://img.shields.io/badge/Solver-OR--Tools%20CP--SAT-443696?style=flat-square)](#architecture)
[![UI](https://img.shields.io/badge/UI-EN%20%2F%20%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9%20RTL%20%C2%B7%20Light%2FDark-1e293b?style=flat-square)](#core-capabilities)
[![Recognition](https://img.shields.io/badge/Kanz%20AI%20Hackathon-7th%20Globally%20%2F%204%2C500%2B%20%C2%B7%20170%20Countries-945f10?style=flat-square)](#hilal-rx-v20)

HILAL Rx models medication dosing during Ramadan and religious fasting as an exact integer constraint-satisfaction problem (**OR-Tools CP-SAT**) over a **minutes-from-iftar** domain (`[0, W]`). Every schedule, mid-month infeasibility prediction, and Minimal Unsatisfiable Subset (MUS) conflict proof is computed deterministically and enforced behind server-side clinical authority gates.

> **Recognition:** Ranked **7th Globally of 4,500+ projects** (*14,000+ participants across 170 countries*) and selected for the **Kanz AI Showroom**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/studio-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/studio-light.png">
  <img alt="HILAL Rx Clinical Scheduling Studio — 30-Night Solved Schedule" src="./docs/assets/studio-dark.png" width="100%">
</picture>

<details>
<summary>More UI previews: 6-City Riyadh → Tromsø Latitude Sensitivity Matrix &amp; MUS Arithmetic Conflict Proof</summary>

![HILAL Rx — 6-City Multi-Latitude Sensitivity Matrix](./docs/assets/latitude-matrix-dark.png)

![HILAL Rx — Cefalexin q8h Minimal Unsatisfiable Subset Conflict Proof](./docs/assets/conflict-proof-light.png)

</details>

---

## Core Capabilities

- **Minutes from iftar (`[0, W]`)** measure elapsed time in UTC between prayer times calculated by `adhanpy`. A fixed local time recurs after 23 hours in spring and 25 hours in autumn on a one-hour clock change. The actual interval between successive dawns also reflects daily changes in solar time.
- **Deletion-Based MUS Proofs:** When a regimen cannot fit inside an eating window, CP-SAT assumption literals + deletion minimization isolate the *minimal* load-bearing set of conflicting constraints (`IN_WINDOW`, `MIN_INTERVAL`, `MAX_INTERVAL`, `FOOD`, `SPACING`) and render a human-readable arithmetic proof.
- **30-Day Multi-Latitude Sensitivity Engine (`v2.0`):** Evaluates verified regimens across six latitude bands (**Riyadh, Makkah, Cairo, London, Glasgow, Tromsø**), surfacing exact `first_failure_day`, `min_slack_min`, and phase transitions (`ALL_FEASIBLE` → `PHASE_TRANSITION` → `INFEASIBLE`).
- **Server-Side Clinical Authority Gates:**
  - Unverified rules (`PHARMACIST_VERIFY`) are rejected (`422`) before reaching the solver.
  - Solver-generated reminders require pharmacist approval. The results page keeps browser reminders and calendar export locked while approval is blocked and uses only the times released by the server for the reviewed case.
  - Bounded pharmacy outreach and single-use review tokens with full SQLite WAL persistence.
- **Bilingual EN / AR RTL UI:** Accessible React + TanStack Start interface featuring a 24-hour constraint timeline SVG, interactive MUS conflict diagram, multi-latitude heatmap table, and 1-click clinical sandbox presets.
- **Production Operations Hardening (`v2.0`):** `X-Request-ID` propagation with structured JSON request logging, `/api/healthz` and `/api/readyz` (SQLite WAL + micro CP-SAT solver check), env-driven CORS (`HILAL_CORS_ORIGINS`), and per-IP sliding-window rate limiting on auth and outreach endpoints.

---

## Architecture

```mermaid
flowchart LR
    UI["TanStack Start + React UI<br/>(EN/AR RTL, 24h SVG, Heatmap)"] -->|/api/*| GW["FastAPI Gateway v2.0<br/>Request-ID · Dynamic CORS · Rate Limiter"]
    GW --> AUTH["Auth & Authority Gates<br/>(PBKDF2, Verified Pharmacist, Audit)"]
    GW --> SOLVER["OR-Tools CP-SAT Engine<br/>Minutes-from-Iftar + Deletion MUS"]
    GW --> SENS["Multi-Latitude Sensitivity<br/>30-Day Solar Drift (adhanpy)"]
    AUTH --> DB[("SQLite WAL<br/>hilal_auth / hilal_cases")]
    SOLVER --> PROFILES["SmPC & Confirmed<br/>Prescription Rules"]
```

### Minimal Unsatisfiable Subset (MUS) Proof Pipeline

```mermaid
flowchart TD
    M["CP-SAT Model with Assumption Literals<br/>(IN_WINDOW, MIN_INTERVAL, MAX_INTERVAL, FOOD, SPACING)"] --> S{"Solve(M)"}
    S -->|OPTIMAL / FEASIBLE| OK["Return Deterministic Schedule + Slack Margins"]
    S -->|INFEASIBLE| CORE["Extract Sufficient Assumptions"]
    CORE --> MIN["Deletion-Based Minimisation<br/>Drop non-load-bearing groups"]
    MIN --> MUS["Minimal Blocking Set + Arithmetic Proof"]
    MUS --> REV["Pharmacist Review Required (No Silent Relaxation)"]
```

### Latitude Compression & Phase Transition

```mermaid
flowchart LR
    R["Riyadh (24.7°N)<br/>~11h 30m -> 10h 36m"] --> C["Cairo (30.0°N)<br/>~11h 20m -> 10h 26m"]
    C --> L["London (51.5°N)<br/>~11h 45m -> 9h 58m"]
    L --> G["Glasgow (55.9°N)<br/>~11h 52m -> 9h 43m"]
    G --> T["Tromsø (69.6°N)<br/>~12h 10m -> 7h 48m"]
```

---

## Repository Layout

```text
Hilal-rx/
├── backend/
│   ├── api/                 # FastAPI routers, auth, calendar/sensitivity, outreach, gates
│   ├── core/                # CP-SAT solver, window math, adhanpy, sensitivity, proof, SQLite WAL
│   ├── data/                # Verified/source-reviewed profiles, fixtures, medicine catalogs
│   ├── n8n/                 # Notification-only workflow templates
│   ├── scripts/             # NHS dm+d & SFDA catalog importers
│   ├── tests/               # Approval gates, solver, DST, sensitivity and operations
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/      # ConstraintTimeline24h, MusConflictDiagram, LatitudeSensitivityMatrix, RecruiterSandboxBar
│   │   ├── lib/             # Typed API client, i18n (EN/AR RTL), prescription helpers
│   │   └── routes/          # Calibrate (/), Medicines, Result, Review, Pharmacist, Intelligence
│   ├── vite.config.ts       # Native Vite + TanStack Start + Nitro (node-server) + Tailwind v4
│   └── package.json
├── .github/workflows/ci.yml # Automated pytest + tsc + eslint + vite build
├── Dockerfile               # Multi-stage Node + Python + Nginx single-origin image
├── docker-compose.yml       # Local/self-hosted container stack with persistent SQLite volume
├── fly.toml                 # Fly.io deployment configuration
├── render.yaml              # Render Blueprint configuration
└── pyproject.toml           # Python project metadata & pytest configuration
```

---

## Quickstart

### 1. Backend (FastAPI + OR-Tools CP-SAT)

```bash
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows:     .venv\Scripts\activate
pip install -r backend/requirements.txt

# Start the API server on :8000
cd backend
uvicorn api.main:app --reload --host 0.0.0.0 --port 8000
```

### 2. Frontend (TanStack Start + Vite)

```bash
cd frontend
npm install
npm run dev
```

The Vite dev server runs on `http://localhost:8080` and proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

## Testing

From the repository root, run all 217 backend tests and the three frontend checks.

```bash
python -m pytest backend/tests -q
cd frontend
npm run typecheck
npm run lint
npm run build
```

---

## Key API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/healthz` | Lightweight liveness probe (`version: "2.0.0"`) |
| `GET` | `/api/readyz` | Readiness probe (SQLite WAL check + micro CP-SAT solve) |
| `POST` | `/api/calibration/preview` | Multi-day offline eating-window drift forecast |
| `POST` | `/api/case` | Single-day deterministic CP-SAT solve or MUS proof |
| `POST` | `/api/month/solve` | Full Ramadan month solve identifying `first_failure` |
| `POST` | `/api/schedule/sensitivity` | 30-day multi-latitude feasibility matrix (`OPTIMAL` / `INFEASIBLE`, `min_slack_min`) |
| `GET` | `/api/schedule/sensitivity/presets` | Curated clinical & phase-transition sensitivity scenarios |
| `POST` | `/api/prescan` | Constraint-relaxation delta analysis without auto-modifying prescriptions |
| `POST` | `/api/case/{cid}/refer` | Patient-initiated referral minting single-use pharmacist review link |
| `POST` | `/api/pharmacy-outreach/draft` | Patient-controlled bounded email draft for external pharmacies |

---

## Configuration & Deployment

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `HILAL_CORS_ORIGINS` | `*` | Comma-separated allowed browser origins (`https://app.example.com`) |
| `HILAL_RATE_LIMIT_PER_MIN` | `120` | Per-IP 60s sliding-window cap on `/api/auth/*` and `/api/pharmacy-outreach/*` |
| `HILAL_ENABLE_DEMO_AUTH` | `0` | Set to `1` only in labelled demonstration environments |
| `HILAL_AUTH_DB` | `data/hilal_auth.sqlite3` | Path to auth SQLite WAL database |
| `HILAL_CASE_DB` | `data/hilal_cases.sqlite3` | Path to case handoff SQLite WAL database |
| `VITE_API_BASE` | `""` (prod) / `http://127.0.0.1:8000` (dev) | Optional override if frontend and API are hosted on separate origins |

### Single-Origin Docker / Cloud Deployment

```bash
docker compose up --build
```

The included `Dockerfile`, `fly.toml`, and `render.yaml` build the TanStack Start SSR bundle and serve both the web application (`/*`) and FastAPI backend (`/api/*`) behind Nginx on port `8080` with persistent SQLite storage and `/api/healthz` checks.

---

[github.com/saqer-am](https://github.com/saqer-am)
