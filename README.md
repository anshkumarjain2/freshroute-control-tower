# FreshRoute — Perishable Logistics Control Tower

[![CI](https://github.com/anshkumarjain2/freshroute-control-tower/actions/workflows/ci.yml/badge.svg)](https://github.com/anshkumarjain2/freshroute-control-tower/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-blue.svg)](backend/pyproject.toml)
[![React 18 + Vite](https://img.shields.io/badge/Frontend-React%2018%20%2B%20Vite-61DAFB.svg)](frontend/package.json)

> **Open-Source Perishable Logistics Control Tower** *(originally built for NEXATHON 2026 · PS-15)*
>
> **One-line summary:** FreshRoute saves fresh produce from spoiling in heat and traffic by combining **Q10 shelf-life physics**, **OR-Tools route & rescue optimization**, **3-agent shared-memory AI orchestration**, **human-in-the-loop approval**, and **2-PDF-per-driver Telegram dispatch** along the Indore farm-to-mandi corridor.

- **Live App:** [https://freshroute-ecru.vercel.app](https://freshroute-ecru.vercel.app) *(Vercel Services: Vite frontend + FastAPI backend)*
- **Interactive API Docs:** `/docs` (local: `http://127.0.0.1:8000/docs`)
- **System Design Image:** [docs/system_design.jpg](docs/system_design.jpg)
- **Database:** SQLite locally (`freshroute.db`) · PostgreSQL-ready via `DATABASE_URL` (Supabase schema migrated with RLS)

---

## System Architecture

![FreshRoute System Architecture](docs/system_design.jpg)

> **Core Engineering Principle:** *Zero LLM math.* AI agents never calculate shelf life, routes, or rupee loss. Every number on screen, in PDFs, on Telegram, or spoken aloud comes directly from the deterministic Python engine (`shelf_life.py`, `planner.py`, `simulation.py`). Fixed seed (`42`) guarantees reproducible demos.

---

## Overview

### The Problem (PS-15)
- Fresh produce spoils rapidly when **storage temperatures change** or **transport is delayed**.
- Standard **FIFO (First-In, First-Out)** treats spinach and potatoes the same — ignoring heat, biological decay, chilling limits, and delivery delays.
- Result: high spoilage (kg), lost farmer income (₹), and slow delivery of high-risk crops.

### Our Solution: FreshRoute
FreshRoute turns reactive farm dispatch into a **predictive, shelf-life-aware control tower**:
1. **Predicts remaining shelf life** continuously using crop-specific Q10 & chilling-injury physics.
2. **Optimizes pickups, trips & capacity** with Google OR-Tools PDP (and pure-Python VRP fallback on serverless).
3. **Rescues at-risk batches** via **Rau Cold Store (3.5°C)** or **local secondary buyers** (Vijay Nagar Local Mart 72%, Pithampur Kitchens 64%) before they spoil.
4. **Explains & proposes changes** in plain **English / Hindi / Hinglish** via 3 shared-memory AI agents.
5. **Requires human approval** before applying new routes — then **dispatches updated PDFs directly to drivers on Telegram**.

### PS-15 Requirements Coverage
| PS-15 Requirement | How FreshRoute Solves It |
|---|---|
| Storage temperature changes & delays | Ambient heat (`may_heatwave` / `december`), temp spikes, cold-room failure, chilling limits, ethylene conflicts, and vehicle delays |
| Estimated remaining shelf life | 5-min Q10 decay integration per crop (`l_ref_hours`, `t_ref_c`, `q10`) with live countdown |
| Vehicle capacity & delays | Multi-trip routing enforcing kg capacity, reefer vs open/ambient truck types, and delay penalties |
| Prioritise high-risk batches | Ranks urgency dynamically; diverts compatible stock to cold store and rescues borderline lots locally |
| Simulate several farms & delayed vehicle | Multiple Indore-region FPO farms, 4 trucks, live delay/shock triggers, plus manual batch & truck planners |
| Compare spoilage & delivery time vs FIFO | **Compare** tab displays **Spoiled (kg)**, **Loss (₹)**, **Safe (%)**, **Avg Harvest-to-Delivery (h)**, and **High-Risk Harvest-to-Delivery (h)** across FIFO, FEFO, Priority-Only, and FreshRoute |

### Core Science & Optimization Engine
- **Q10 + Chilling-Injury Model (`backend/app/shelf_life.py`):**
  $$L(T) = L_{\text{ref}} \cdot Q_{10}^{(T_{\text{ref}} - T)/10}$$
  - Integrated every **5 simulated minutes**.
  - Below a crop's chilling limit (e.g., banana 13°C, tomato 10°C, potato 7°C), shelf life decays **faster** — preventing cold-storage mistakes.
  - Loss curve: **0% loss** at ≥30% remaining shelf life, rising linearly to **100%** at 0%.
- **OR-Tools Routing + Rescue (`backend/app/planner.py`):**
  - Enforces truck capacity, repeat trips, soft deadlines weighted by `kg × price`.
  - Cold-store compatibility matrix checks **capacity + chilling limits + ethylene conflicts**.
  - Automatically falls back to `python_vrp_solver` on lean Vercel serverless bundles.
- **Fair Testing Guarantee:** FIFO, FEFO, Priority-Only, and FreshRoute run on the **exact same fleet, capacities, noisy travel times, temperatures, and disruption timings**.

### 3-Agent Shared-Memory AI + Approval Gate
- **Floating `FreshRoute Copilot`** (bottom-right mini-truck button) coordinates 3 specialized agents over `SharedAgentMemory`:
  1. **Orchestrator:** Zero-LLM EN/HI/Hinglish rule router + task delegation + concise synthesis.
  2. **Cold-Chain Agent:** Stock, shelf-life risk, temperature, and chilling/ethylene safety audit.
  3. **Fleet & Route Agent:** Trucks, routes, deliveries, rescue options, and FIFO/FEFO comparisons.
- **Simple, Scannable Replies:** Shows a short strategy line, **1-line updated route per truck** (with exact `from TRK-X` swaps), loss / safe % / savings vs FIFO, and an inline **Approve / Reject** banner.
- **Human-in-the-Loop Safety:** Agents only propose — nothing applies until the dispatcher clicks **Approve** (protected by an in-flight double-click lock).
- **Voice & Bilingual Support:** `EN` / `HI` toggle (can reply in Hindi even when asked in English), hold-to-talk mic, **Live Voice Agent** (`POST /api/agent/live`), and neural female TTS (`Aoede`) with browser fallback.

### Key Screens
| Screen | Purpose |
|---|---|
| **Login / Sign Up / Demo** | Glassmorphic entry gate with **Supabase Auth** (`emailRedirectTo` origin-aware) + 1-click **Demo** button |
| **Control Tower** | Live animated SVG corridor **&** real **Google Maps Platform** / OSM toggle, KPIs, shock controls, risk-ranked batches |
| **Plan** | Truck filter, per-truck route picture, **Telegram**, **Copy**, **Driver View**, **Download Driver PDF**, load vs capacity chart, ₹ saved per decision, **Manual Fleet Planner** |
| **Warehouses** | **Rau Cold Store** live temp/capacity, chilling & ethylene compatibility matrix, **Manual Inventory Planner** |
| **Compare** | Spoilage + delivery time table, gain attribution chart, **50-scenario honest benchmark** |
| **Mobile Driver View** | `/driver/TRK-1` — bypasses login so drivers tap 1 link for live stops, Google Maps navigation & PDF |

### Last-Mile Execution: Strategy PDFs & Telegram Dispatch
- **Strategy-Synced A4 PDFs (`pdf_export.py` + `POST /api/plan/driver-pdf`):**
  - Generated directly from the active on-screen plan with `Cache-Control: no-store` and versioned filenames (`FreshRoute_{TRK}_Trip_Sheet_v{ver}.pdf`).
  - Header shows **Strategy**, **Approval Status** (`[APPLIED]` / `[PROPOSED]`), **Expected Loss (₹)**, **Safe (%)**, and **Recovered (₹)**.
- **2-PDF-Per-Driver Telegram Dispatch (`telegram_dispatch.py`):**
  - Zero per-message cost, no DLT / template approval required.
  - On **Approve**, each driver receives **2 PDFs with specific captions**:
    1. **Driver-specific PDF** (`FreshRoute_{TRK}_Trip_Sheet_v{ver}.pdf`) with their stop-by-stop route.
    2. **All-Trucks PDF** (`FreshRoute_All_Trucks_Trip_Sheet_v{ver}.pdf`) for fleet-wide context.
  - Route-signature deduplication (no version bias, 120s window) stops duplicate spam while guaranteeing fresh PDFs whenever strategy or routes change.
  - Supports placeholder chat IDs (e.g., `PLACEHOLDER_TRK3`, `PLACEHOLDER_TRK4`) and caches `403` unstarted chats cleanly.

### Verified 50-Scenario Benchmark
*Mixed May heatwave / December weather · Seed 100 · Fair identical-fleet testing:*

| Strategy | Avg Loss (₹) | Avg Spoiled (kg) | Safe Delivery % |
|---|---:|---:|---:|
| **FIFO (Baseline)** | ₹98,384 | 1,790.1 kg | 66.7% |
| **FEFO** | ₹72,884 | 1,451.7 kg | 68.7% |
| **FreshRoute (Priority Only)** | ₹68,880 | — | — |
| **FreshRoute (Full + Rescue)** | **₹66,123** | **1,262.9 kg** | **71.1%** |

- **Avg Savings vs FIFO:** **₹32,260 / day** (**₹29,503** from priority ordering + **₹2,757** from rescue options)
- **Honest Failure Reporting:** FreshRoute lost **`2 / 50`** scenarios vs FIFO and **`10 / 50`** vs FEFO — proving real, unbiased benchmarking instead of cherry-picked numbers.

### Feasibility, Scalability & Limitations
- **Why it scales for real Indian FPOs:** Zero-cost Telegram bot (works on basic Android phones), printable A4 trip sheets for low-tech drivers, PostgreSQL/Supabase schema ready, and modular FastAPI + React stack.
- **Current Limitations (and Production Path):**
  - *Sensors:* Live truck GPS & temperatures are currently simulated (MVP). Production connects BLE temp loggers, GPS pings, and driver mobile check-ins via the same API.
  - *Vercel DB:* Without `DATABASE_URL` set in Vercel env, serverless falls back to per-container `/tmp/freshroute.db` (mitigated via approval snapshot materialization & POST-based PDF rendering). Wiring the existing Supabase Postgres Transaction Pooler URI makes cloud state globally persistent.
  - *Solver:* Full Google OR-Tools runs locally; Vercel runs the lean `python_vrp_solver` fallback to stay under the 225 MB serverless limit.

### 3-Minute Live Demo Flow
1. **0:00 – 0:30 · Entry & Context:** Click **Demo — Enter Live Control Tower** → show Indore farms, ambient heat, and risk-ranked batches.
2. **0:30 – 1:15 · Live Disruption:** Trigger **`TRK-2` delay** → open **FreshRoute Copilot** → highlight the short strategy line and per-truck updated routes (`from TRK-X` swaps).
3. **1:15 – 1:45 · Approval & Dispatch:** Click **Approve** → point out the approval lock and show the **2 updated PDFs** arriving on Telegram.
4. **1:45 – 2:30 · Proof vs FIFO:** Open **Compare** → show **Spoiled (kg)**, **Loss (₹)**, **Delivery Time (h)**, and the 50-scenario benchmark.
5. **2:30 – 3:00 · Cold-Chain & Driver View:** Briefly open **Warehouses** (ethylene/chilling matrix) and **Plan** (truck route picture + fresh Driver PDF download).

### Frequently Asked Questions
- **How do you detect truck delay or temperature drop in real life?**
  *MVP simulates sensor feeds; in production, GPS/BLE loggers or 1-tap driver mobile check-ins post to the exact same FastAPI endpoints.*
- **Why did a batch like Banana (B-11) shift when TRK-2 didn't carry it?**
  *Delaying TRK-2 triggers **fleet-wide rebalancing** across all 4 trucks — freeing faster capacity on TRK-1/3/4 to minimize total rupee loss across the whole network.*
- **How does the AI avoid hallucinating prices, weights, or routes?**
  *Strict separation — Q10 physics and OR-Tools compute every number in Python. The LLM only routes commands, summarizes verified tool output, and waits for human approval.*
- **How does it work for drivers who don't use complex apps?**
  *Printable A4 PDF trip sheets + Telegram Bot messages (no DLT/template fees) + a login-free mobile route link (`/driver/TRK-1`) with 1-tap Google Maps navigation.*

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts, Google Maps Platform (`@vis.gl/react-google-maps`) / Leaflet |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy, Pydantic, HTTPX |
| **Optimization & Physics** | Google OR-Tools PDP (`pywrapcp`), pure-Python VRP fallback, Q10 + chilling-injury decay model |
| **AI & Voice** | Gemini 3 Flash (`gemini/gemini-3-flash-preview`), 3-agent shared-memory orchestration, Gemini Neural TTS (`Aoede`), Web Speech API / `faster-whisper` STT |
| **Auth, Data & Dispatch** | Supabase Auth (JWT), SQLite / PostgreSQL (Supabase), Pure-Python A4 PDF (`pdf_export.py`), Telegram Bot API |
| **Hosting** | Vercel Services (`vercel.json` — Vite frontend + FastAPI backend) |

---

## Quick Start

### Option A: Windows

```bat
REM 1. One-time setup (Python 3.12 venv, CrewAI, OR-Tools, Whisper, frontend build)
setup.bat

REM 2. Configure backend\.env and frontend\.env.local
REM    See backend\.env.example and frontend\.env.example

REM 3. Start FreshRoute on http://127.0.0.1:8000 (API docs at /docs)
run.bat
```

### Option B: Linux / macOS

```bash
# 1. One-time setup
chmod +x scripts/setup.sh scripts/run.sh
./scripts/setup.sh

# 2. Configure backend/.env and frontend/.env.local
#    See backend/.env.example and frontend/.env.example

# 3. Start FreshRoute on http://127.0.0.1:8000 (API docs at /docs)
./scripts/run.sh
```

### Key Environment Variables

**Backend (`backend/.env` / Vercel Production)**
- `DATABASE_URL` — `sqlite:///./freshroute.db` locally, or PostgreSQL / Supabase Transaction Pooler URI for persistent cloud state
- `GEMINI_API_KEY` — Gemini API key (server-side only) · `GEMINI_4_API_KEY` — optional separate key for Live Voice Agent
- `FRESHROUTE_LLM_MODEL` — defaults to `gemini/gemini-3-flash-preview`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_DEFAULT_CHAT_ID`, `TELEGRAM_DRIVER_CHATS` — JSON map (supports placeholders until linked):
  ```json
  {"TRK-1":"<CHAT_ID_TRK1>","TRK-2":"<CHAT_ID_TRK2>","TRK-3":"PLACEHOLDER_TRK3","TRK-4":"PLACEHOLDER_TRK4"}
  ```
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` — optional server-side JWT verification (`/api/auth/me`)
- `CREWAI_TRACING_ENABLED=false`, `CREWAI_DISABLE_TELEMETRY=true`

**Frontend (`frontend/.env.local` / Vercel Production)**
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase Auth client (never expose `service_role`)
- `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_MAP_ID` — enables Google Maps JS API (`DEMO_MAP_ID` default)

> **Supabase Auth Setup:** In **Authentication → URL Configuration**, set **Site URL** to `https://freshroute-ecru.vercel.app` and add `https://freshroute-ecru.vercel.app/**` and `http://127.0.0.1:8000/**` to **Redirect URLs**.

---

## Key API Endpoints

| Group | Endpoints |
|---|---|
| Health & Auth | `GET /api/health`, `GET /api/auth/me` |
| Simulation & State | `GET /api/state`, `POST /api/reset`, `POST /api/sim/tick`, `POST /api/settings/no-sensor` |
| Disruptions & Judge Mode | `POST /api/events/delay-truck2`, `delay-vehicle`, `breakdown-vehicle`, `temp-spike`, `cold-room-failure`, `judge-mode`, `replan` |
| Planning, PDF & Approval | `GET /api/plan`, `GET /api/plan/driver-pdf`, `POST /api/plan/driver-pdf`, `POST /api/plan/approve`, `POST /api/plan/reject` |
| Warehouses & Data | `GET /api/warehouses`, `POST /api/warehouses/update`, `GET /api/crops`, `GET /api/events`, `POST /api/batches`, `DELETE /api/batches/{batch_code}`, `POST /api/vehicles`, `POST /api/farms` |
| Comparison & Benchmark | `GET /api/compare`, `POST /api/benchmark/run`, `GET /api/benchmark/latest` |
| Agents, Voice & Dispatch | `POST /api/agent/command`, `POST /api/agent/live`, `GET /api/agent/runs`, `POST /api/voice/transcribe`, `POST /api/voice/speak`, `POST /api/dispatch/telegram/{vehicle_code}` |

---

## Running Tests & Terminal Comparison

```powershell
$env:PYTHONPATH = "backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
backend\.venv\Scripts\python.exe -m app.cli_compare
```

---

## Project Structure

```text
freshroute-control-tower/
├── .github/
│   ├── ISSUE_TEMPLATE/          # Bug report, feature request & config templates
│   ├── workflows/ci.yml         # Automated pytest + frontend TypeScript/Vite CI
│   └── PULL_REQUEST_TEMPLATE.md
├── backend/
│   ├── app/
│   │   ├── agents/              # 3-agent orchestrator, router, tools, guardrails
│   │   ├── benchmark.py         # 50-scenario fair benchmark runner
│   │   ├── cli_compare.py       # Terminal FIFO / FEFO / FreshRoute report
│   │   ├── config.py            # Env settings, Vercel /tmp guard, log redaction
│   │   ├── database.py          # SQLAlchemy engine & SQLite WAL/busy_timeout
│   │   ├── main.py              # FastAPI routes, PDF/Telegram endpoints, static serve
│   │   ├── models.py            # Relational schema (plans, stops, batches, runs...)
│   │   ├── pdf_export.py        # Pure-Python A4 strategy & driver trip PDF generator
│   │   ├── planner.py           # OR-Tools PDP + Python VRP fallback + rescue
│   │   ├── schemas.py           # Pydantic API models
│   │   ├── seed.py              # Indore farms, 7 crops, 4 vehicles, 18 batches
│   │   ├── shelf_life.py        # Q10 + chilling-limit physics + weather band
│   │   ├── simulation.py        # Live sim, shocks, Judge Mode, approval gate
│   │   ├── telegram_dispatch.py # 2-PDF/driver dispatch, dedup, placeholder guard
│   │   ├── travel.py            # Distance × 1.3 / speed + traffic noise
│   │   └── voice.py             # faster-whisper STT fallback
│   ├── tests/                   # Automated pytest suite
│   ├── pyproject.toml           # Python project, pytest & ruff configuration
│   ├── requirements.txt         # Lean Vercel serverless deps
│   ├── requirements-vercel.txt  # Vercel deps + OR-Tools
│   └── requirements-local.txt   # Full local stack (OR-Tools, CrewAI, Whisper)
├── frontend/
│   └── src/
│       ├── components/          # ControlTower, PlanView, WarehouseView, CompareView,
│       │                        # AgentRoom, FloatingTruckChatbot, AuthGate, DriverView,
│       │                        # LivingWorldMap, GoogleMapCanvas, LiveVoiceAgentModal,
│       │                        # ManualFleetPlanner, ManualInventoryPlanner, VoiceBar
│       ├── lib/supabase.ts      # Supabase browser client
│       ├── utils/driverDispatch.ts # Versioned PDF POST download & copy helpers
│       ├── App.tsx              # Auth gate, header, tabs, action locks
│       └── api.ts / types.ts    # Typed API client & formatters
├── docs/
│   ├── system_design.jpg        # System architecture diagram
│   ├── EXPLAIN.md               # Simple-English guide to model, optimizer & agents
│   └── PITCH.md                 # Extended demo notes & Q&As
├── scripts/
│   ├── setup.sh                 # Linux / macOS one-time setup
│   └── run.sh                   # Linux / macOS launcher
├── setup.bat / run.bat          # Windows setup & launcher
├── vercel.json                  # Vercel Services config (frontend + backend)
├── LICENSE                      # MIT License
├── CONTRIBUTING.md              # Contribution guidelines & local dev workflow
├── CODE_OF_CONDUCT.md           # Contributor Covenant v2.1
├── SECURITY.md                  # Vulnerability reporting & secret handling policy
└── CHANGELOG.md                 # Release history
```

---

## Contributing, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, coding principles (*zero LLM math*, *human-in-the-loop safety*, *fair benchmarking*), and pull request checks.
- **Code of Conduct:** Please follow our [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Security:** Report vulnerabilities responsibly per [SECURITY.md](SECURITY.md).
- **Changelog:** Tracked in [CHANGELOG.md](CHANGELOG.md).
- **License:** Released under the [MIT License](LICENSE).

---

## Additional Documentation
- [docs/system_design.jpg](docs/system_design.jpg) — High-resolution system architecture diagram
- [docs/EXPLAIN.md](docs/EXPLAIN.md) — Shelf-life model, optimizer, 3-agent architecture & voice in simple English
- [docs/PITCH.md](docs/PITCH.md) — Extended demo script, Q&As, limitations & scale-up path
