# FreshRoute — Perishable Logistics Control Tower (NEXATHON 2026 PS-15)

FreshRoute reduces fresh-produce spoilage along the Indore corridor by combining a **Q10 + chilling-injury shelf-life engine**, **Google OR-Tools pickup-and-delivery routing**, **multi-option rescue optimization**, **CrewAI Flow multi-agent orchestration (Gemini 3.6 Flash)**, **approval-gated re-planning**, **Supabase Auth**, **Google Maps Platform**, and **bilingual English / Hindi / Hinglish voice control** inside a bright **Living Produce Control Tower**.

- **Live Deployment:** [https://freshroute-ecru.vercel.app](https://freshroute-ecru.vercel.app) *(Vercel Services: Vite frontend + FastAPI backend)*
- **API Docs (Swagger):** `/docs` (local: `http://127.0.0.1:8000/docs`)
- **Database:** SQLite locally (PostgreSQL-ready via `DATABASE_URL`; Supabase Postgres schema migrated with RLS enabled)

> **Core rule:** LLM agents never compute shelf life or routes themselves. Every number on screen or spoken aloud comes directly from the deterministic Python engine (`shelf_life.py`, `planner.py`, `simulation.py`). Fixed random seed (`42`) reproduces the exact same scenario every time.

---

## Key Features

### 1. Bright Living Control Tower UI
- **Animated SVG World (`LivingWorldMap.tsx`)**: Indian truck-art style map of the Indore corridor (Sanwer, Depalpur, Hatod, Betma, Mhow, Dewas → **Choithram Mandi**, **Rau Cold Store**, **Vijay Nagar Local Mart**, **Pithampur Kitchens**) with spinning wheels, smoke puffs & blinking hazards on delayed/broken trucks, waving farmers, opening cold-store bay door with frost/outage alarm, scalloped mandi awning, and animated rescued crates.
- **Real Map Toggle (`MapCanvas.tsx` / `GoogleMapCanvas.tsx`)**: Switch seamlessly between the animated SVG world and a real map — automatically uses **Google Maps Platform** (`@vis.gl/react-google-maps` + `AdvancedMarker`) when `VITE_GOOGLE_MAPS_API_KEY` is configured, or falls back to OpenStreetMap (Leaflet).
- **Produce Crate Risk Faces**: Every batch row shows a **Fresh** (green smile), **Sweating** (amber), or **Wilted** (red) crate face alongside remaining hours, urgency ranking, and bilingual Farmer SMS preview.
- **Entity Inspector Drawer & Animations Toggle**: Click any truck, farm, cold store, mandi, batch, or robot agent to inspect live backend state. Includes a one-click **Animations off/on** switch and respects `prefers-reduced-motion`.

### 2. Deterministic Engine & Rescue Optimizer
- **Q10 + Chilling-Injury Physics (`shelf_life.py`)**: 5-minute integration steps using $L(T) = L_{\text{ref}} \cdot Q_{10}^{(T_{\text{ref}} - T)/10}$. Below a crop's chilling limit (e.g., banana 13°C, tomato 10°C, potato 7°C), life is consumed **faster**, not slower.
- **Configurable Loss Curve**: 0% spoilage loss if ≥30% remaining shelf life at delivery, rising linearly to 100% at 0%.
- **OR-Tools PDP Routing (`planner.py`)**: Repeat trips allowed, vehicle capacity enforced, soft deadlines weighted by `kg × price`, with greedy fallback.
- **Multi-Option Rescue**: For batches that cannot reach Choithram Mandi safely, chooses whichever recovers the most rupees across **Rau Cold Store**, **secondary local buyers** (Vijay Nagar 72%, Pithampur 64%), or a **later trip** — respecting cold-store capacity, chilling limits, and ethylene conflicts.
- **Fair Testing**: Compares **FIFO**, **FEFO**, **FreshRoute (Priority Only)**, and **FreshRoute (Priority + Rescue)** on identical vehicles, capacities, noisy actual travel times, temperatures, and simultaneous disruption timing.

### 3. Dedicated Screens
| Tab | Purpose |
|---|---|
| **Control Tower** | KPIs, animated map / real map toggle, disruption buttons, Judge Mode, No-Sensor Mode, risk-ranked batches, 5-character Agent Room, decision log, live temperature chart |
| **Plan** | Vehicle trip timelines (Before vs After vs Proposed), load vs capacity chart, cold store & rescue assignments, **Rupees Saved per Decision** table (negatives highlighted honestly in red), stop manifest, approximate crop parameter table |
| **Warehouses** | Live **Rau Cold Store** chamber temperature/capacity sliders, outage simulation & compressor restore, and batch-by-batch **chilling/ethylene compatibility matrix** |
| **Compare** | Fair-testing table, gain attribution (priority ordering vs rescue options), and **50-scenario honest benchmark** reporting how often FreshRoute loses |

### 4. Four Judge & Realism Features
1. **Last Safe Action Countdown**: Simulates delayed start times for each at-risk batch and shows the latest safe dispatch time with a live countdown (or `"No safe action"`).
2. **Judge Mode**: Pick any truck, delay (0–240 min), and ambient temperature (10–50°C), then trigger a live re-plan directly on the engine.
3. **Per-Decision Rupees Saved**: Compares expected loss **with vs without** each batch's decision under identical conditions — including negative results in red.
4. **No-Sensor Mode**: Replaces live sensors with a weather-profile temperature band (±4°C), displays **Best / Worst** remaining hours, and plans conservatively on the worst case.

### 5. Multi-Agent Orchestration, Voice & Auth
- **5-Character Agent Room (`AgentRoom.tsx`)**: Animated robot cards for **Risk Analyst**, **Logistics Planner**, **Rescue Broker**, **Safety Auditor**, and **Communicator**, driven live by `agent_runs` / `agent_steps` (`crewai.events`).
- **Rule Router + CrewAI Flow (`backend/app/agents/`)**: English, Hindi, and Hinglish commands hit a zero-LLM rule matcher first; disruptions trigger the 5-agent sequential crew with **code guardrails** (max 2 retries). **Approval Gate**: agents only propose — nothing applies until you click **Approve & Apply** or confirm.
- **Voice Assistant (`VoiceBar.tsx`)**: Push-to-talk (hold **Mic** or **Space**), Web Speech API (`en-IN` / `hi-IN`) with local `faster-whisper` backend fallback, and warm Indian female `speechSynthesis` replies with captions and mute.
- **Supabase Auth (`AuthGate.tsx`)**: Email/password Login & Sign Up powered by Supabase Auth, plus **Continue to Demo as Guest** for instant judging.

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["Frontend (React + TypeScript + Vite + Tailwind)"]
    CT["Control Tower<br/>(LivingWorldMap + Google/OSM Map<br/>+ 5-Agent Room + Voice)"]
    PL["Plan View<br/>(Timelines + ₹ Saved/Decision)"]
    WH["Warehouses View<br/>(Rau Cold Store + Compat Matrix)"]
    CM["Compare View<br/>(Attribution + 50-Run Benchmark)"]
  end

  subgraph API["Backend (Python 3.12 + FastAPI)"]
    REST["REST API (/api/*, /docs)"]
    VOICE["faster-whisper STT Fallback"]
  end

  subgraph AI["CrewAI Flow Orchestrator (Gemini 3.6 Flash)"]
    ROUTER["EN/HI/Hinglish<br/>Rule Matcher (0 LLM)"]
    CREW["5-Agent Sequential Crew<br/>Risk → Planner → Rescue → Auditor → Communicator"]
    GUARD["Code Guardrails<br/>(Capacity / Chilling / Ethylene / Numbers)"]
  end

  subgraph ENGINE["Deterministic Engine (No LLM Math)"]
    Q10["Q10 + Chilling-Limit<br/>5-min Shelf-Life Physics"]
    OR["OR-Tools PDP (5s / 2s cap)<br/>+ Greedy Fallback"]
    SIM["SimulationManager<br/>+ Approval Gate + Judge/No-Sensor"]
  end

  DB[("SQLite (local / Vercel /tmp)<br/>or PostgreSQL / Supabase")]
  AUTH["Supabase Auth (JWT)"]

  CT & PL & WH & CM --> REST
  UI --> AUTH
  REST --> AUTH & VOICE & ROUTER & SIM
  ROUTER -->|direct cmd| SIM
  ROUTER -->|disruption| CREW
  CREW --> GUARD --> SIM
  SIM --> Q10 & OR
  SIM & CREW --> DB
```

---

## Quick Start (Windows Local)

```bat
REM 1. One-time setup (Python 3.12 venv, pinned CrewAI/OR-Tools/Whisper, frontend build)
setup.bat

REM 2. Configure backend\.env with GEMINI_API_KEY (and optional Supabase / Google Maps keys)
REM    See backend\.env.example and frontend\.env.example

REM 3. Start FreshRoute on http://127.0.0.1:8000 (API docs at /docs)
run.bat
```

### Environment Variables

**Backend (`backend/.env`, see `backend/.env.example`)**
- `DATABASE_URL` — `sqlite:///./freshroute.db` (default) or PostgreSQL connection URI
- `GEMINI_API_KEY` — Gemini API key kept strictly server-side
- `FRESHROUTE_LLM_MODEL` — defaults to `gemini/gemini-3.6-flash`
- `CREWAI_TRACING_ENABLED=false`, `CREWAI_DISABLE_TELEMETRY=true`
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` — optional token verification via `/api/auth/me`
- `ORTOOLS_TIME_LIMIT_SECONDS=5`, `AGENT_ORTOOLS_TIME_LIMIT_SECONDS=2`

**Frontend (`frontend/.env`, see `frontend/.env.example`)**
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase Auth client (never use `service_role` in frontend)
- `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_MAP_ID` — enables Google Maps JS API (`DEMO_MAP_ID` default)

> **Vercel Deploy Note:** `backend/requirements.txt` contains the lean serverless dependency set to stay under Vercel's 225 MB bundle limit (with direct Gemini REST fallback), while `backend/requirements-local.txt` installs the full local stack (`ortools`, `crewai`, `faster-whisper`) via `setup.bat`.

---

## Key API Endpoints

| Group | Endpoints |
|---|---|
| Health & Auth | `GET /api/health`, `GET /api/auth/me` |
| Simulation & State | `GET /api/state`, `POST /api/reset`, `POST /api/sim/tick`, `POST /api/settings/no-sensor` |
| Disruptions & Judge Mode | `POST /api/events/delay-truck2`, `delay-vehicle`, `breakdown-vehicle`, `temp-spike`, `cold-room-failure`, `judge-mode`, `replan` |
| Planning & Approval | `GET /api/plan`, `POST /api/plan/approve`, `POST /api/plan/reject` |
| Warehouses & Data | `GET /api/warehouses`, `POST /api/warehouses/update`, `GET /api/crops`, `GET /api/events`, `POST /api/batches`, `vehicles`, `farms` |
| Comparison & Benchmark | `GET /api/compare`, `POST /api/benchmark/run`, `GET /api/benchmark/latest` |
| Agents, Voice & SMS | `POST /api/agent/command`, `GET /api/agent/runs`, `GET /api/agent/runs/{run_id}`, `POST /api/voice/transcribe`, `GET /api/sms-preview/{batch_code}` |

---

## 5-Step Live Demo Script
1. `"What is most at risk right now?"`
2. `"Truck 2 do ghante late hai"` *(proposes v2; five agents animate in the Agent Room)*
3. `"Why did you suggest that change?"`
4. `"Haan, plan apply karo"` *(explicit user approval applies v2)*
5. `"FIFO se compare karo"` *(opens the Compare view)*

---

## Running Tests & Terminal Comparison

```powershell
$env:PYTHONPATH = "backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
backend\.venv\Scripts\python.exe -m app.cli_compare
```

All **33 / 33** automated pytest tests cover shelf-life physics, capacity constraints, unique batch assignment, seed determinism, completed-stop preservation on re-plan, strict approval gating, and 15 EN/HI/Hinglish agent command routing tests.

---

## Verified 50-Scenario Benchmark (Mixed May/December, Seed 100)

| Strategy | Avg Loss (₹) | Avg Spoiled (kg) | Safe % |
|---|---:|---:|---:|
| **FIFO** | ₹98,384 | 1,790.1 kg | 66.7% |
| **FEFO** | ₹72,884 | 1,451.7 kg | 68.7% |
| **FreshRoute (Priority Only)** | ₹68,880 | — | — |
| **FreshRoute (Full + Rescue)** | **₹66,123** | **1,262.9 kg** | **71.1%** |

- Average savings vs FIFO: **₹32,260/day** (₹29,503 priority ordering + ₹2,757 rescue options)
- Honest failure reporting: FreshRoute lost **`2 / 50`** vs FIFO and **`10 / 50`** vs FEFO.

---

## Project Structure

```text
Fresh_route/
├── backend/
│   ├── app/
│   │   ├── agents/          # CrewAI Flow, router, tools, guardrails
│   │   ├── benchmark.py     # 50-scenario fair benchmark runner
│   │   ├── cli_compare.py   # Terminal FIFO / FEFO / FreshRoute report
│   │   ├── config.py        # Env settings (incl. Vercel /tmp SQLite guard)
│   │   ├── database.py      # SQLAlchemy engine & SQLite WAL/busy_timeout
│   │   ├── main.py          # FastAPI routes & static frontend serving
│   │   ├── models.py        # 11-table relational schema w/ FKs
│   │   ├── planner.py       # OR-Tools PDP + rescue + Last Safe Action + ₹ saved
│   │   ├── schemas.py       # Pydantic API models
│   │   ├── seed.py          # Indore farms, 7 crops, 4 vehicles, 18 batches
│   │   ├── shelf_life.py    # Q10 + chilling-limit physics + weather band
│   │   ├── simulation.py    # Live sim, shocks, Judge Mode, approval gate
│   │   ├── travel.py        # Distance × 1.3 / speed + traffic noise
│   │   └── voice.py         # faster-whisper STT fallback
│   ├── tests/               # 33 pytest checks
│   ├── requirements.txt     # Lean Vercel serverless deps
│   └── requirements-local.txt # Full local stack (OR-Tools, CrewAI, Whisper)
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── AgentRoom.tsx        # 5 animated robot agents + command bar
│       │   ├── AuthGate.tsx         # Supabase Login / Sign Up + Guest mode
│       │   ├── CompareView.tsx      # Strategy attribution + 50-run benchmark
│       │   ├── ControlTower.tsx     # Main KPIs, disruptions, crates, inspector
│       │   ├── GoogleMapCanvas.tsx  # Google Maps Platform AdvancedMarker view
│       │   ├── LivingWorldMap.tsx   # Animated SVG Indore corridor & warehouse
│       │   ├── MapCanvas.tsx        # Google Maps / Leaflet wrapper
│       │   ├── PlanView.tsx         # Timelines, capacity, ₹ saved table
│       │   ├── VoiceBar.tsx         # Push-to-talk & Indian female TTS hook
│       │   └── WarehouseView.tsx    # Rau Cold Store sliders & compat matrix
│       ├── lib/supabase.ts          # Supabase browser client
│       ├── App.tsx                  # Bright header, tabs, playback, modals
│       └── api.ts / types.ts        # Typed API client & formatters
├── docs/
│   ├── EXPLAIN.md           # Simple-English guide to model, optimizer & agents
│   └── PITCH.md             # 3-min demo script, 10 judge Q&As & scale-up path
├── setup.bat                # One-time Windows setup
├── run.bat                  # Single-port local launcher
└── vercel.json              # Vercel Services config (frontend + backend)
```

---

## Documentation
- [docs/EXPLAIN.md](docs/EXPLAIN.md) — Shelf-life model, optimiser, CrewAI agents & voice in simple English
- [docs/PITCH.md](docs/PITCH.md) — 3-minute demo script, 10 judge Q&As, limitations & scale-up path
