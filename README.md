# FreshRoute — Perishable Logistics Control Tower (NEXATHON 2026 PS-15)

FreshRoute reduces fresh-produce spoilage along the Indore corridor by combining a **Q10 + chilling-injury shelf-life engine**, **Google OR-Tools pickup-and-delivery routing**, **multi-option rescue optimization**, **3-agent shared-memory CrewAI orchestration (`gemini/gemini-3-flash-preview`)**, **approval-gated re-planning**, **Google Maps Platform**, **Driver Trip Sheet PDF export**, and **bilingual English / Hindi / Hinglish voice & Live AI control** inside a bright **Living Produce Control Tower**.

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
| **Control Tower** | KPIs, animated map / real map toggle, disruption buttons, No-Sensor Mode, risk-ranked batches, full-width decision log |
| **Plan** | Truck filter bar, interactive Google/OSM Route Map + trip stop flow cards for the selected truck, **Telegram**, **SMS**, **Copy**, **Driver View**, and **Download Driver PDF**, timelines, load vs capacity chart, cold store & rescue assignments, **Rupees Saved per Decision** table, stop manifest, **Manual Fleet & Trip Planner** (add trucks & plan trips) |
| **Driver View (`/driver/TRK-1`)** | Mobile-first auto-refreshing route view with 1-tap Google Maps navigation, cargo details, and PDF download |
| **Warehouses** | Live **Rau Cold Store** status, batch-by-batch **chilling/ethylene compatibility matrix**, and **Manual Inventory & Trip Planner** (add/remove batches & plan trips) |
| **Compare** | Gain attribution (priority ordering vs rescue options) and **50-scenario honest benchmark** reporting how often FreshRoute loses |

### 4. Four Judge & Realism Features
1. **Last Safe Action Countdown**: Simulates delayed start times for each at-risk batch and shows the latest safe dispatch time with a live countdown (or `"No safe action"`).
2. **Judge Mode**: Pick any truck, delay (0–240 min), and ambient temperature (10–50°C), then trigger a live re-plan directly on the engine.
3. **Per-Decision Rupees Saved**: Compares expected loss **with vs without** each batch's decision under identical conditions — including negative results in red.
4. **No-Sensor Mode**: Replaces live sensors with a weather-profile temperature band (±4°C), displays **Best / Worst** remaining hours, and plans conservatively on the worst case.

### 5. 3-Agent Shared-Memory Orchestration, Live Voice & Copilot
- **Floating `FreshRoute Copilot` (`FloatingTruckChatbot.tsx` + `AgentRoom.tsx`)**: Bottom-right mini-truck button opens a clean vertical copilot panel with a compact 3-agent status strip (**Orchestrator**, **Fleet & Route Manager**, **Inventory & Cold-Chain Manager**), `EN` / `HI` language toggle (replies in Hindi even when asked in English), KPI pills, collapsible trace, quick prompts, and push-to-talk mic.
- **Top-Bar `Live` Voice Agent (`LiveVoiceAgentModal.tsx`)**: Located next to **Reset** for hands-free real-time voice conversations grounded in all live inventory batches, trucks, and trips (`POST /api/agent/live`).
- **Rule Router + 3-Agent Crew (`backend/app/agents/`)**: English, Hindi, and Hinglish commands hit a zero-LLM rule matcher first; inventory edits (`add`/`update`/`remove` batches), trip edits (`reassign` batch to truck/trip, update truck capacity/trips), and disruptions run through the 3-agent shared-memory crew (`SharedAgentMemory`) with **code guardrails** and plain-language solutions. **Approval Gate**: agents only propose — nothing applies until you click **Approve**.
- **Neural Female TTS (`VoiceBar.tsx` + `/api/voice/speak`)**: Uses `gemini-2.5-flash-preview-tts` (`Aoede` warm female voice) with automatic browser `speechSynthesis` fallback, plus Web Speech API (`en-IN` / `hi-IN`) and local `faster-whisper` STT fallback.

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

  subgraph AI["CrewAI Flow Orchestrator (Gemini 3 Flash)"]
    ROUTER["EN/HI/Hinglish<br/>Rule Matcher (0 LLM)"]
    CREW["3-Agent Shared-Memory Crew<br/>Orchestrator ↔ Inventory & Cold-Chain ↔ Fleet & Route"]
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
- `GEMINI_4_API_KEY` — optional separate key for the Live Voice Agent
- `FRESHROUTE_LLM_MODEL` — defaults to `gemini/gemini-3-flash-preview`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_DEFAULT_CHAT_ID`, `TELEGRAM_DRIVER_CHATS` — Telegram Bot API driver dispatch (route + PDF)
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
| Planning & Approval | `GET /api/plan`, `GET /api/plan/driver-pdf`, `POST /api/plan/approve`, `POST /api/plan/reject` |
| Warehouses & Data | `GET /api/warehouses`, `POST /api/warehouses/update`, `GET /api/crops`, `GET /api/events`, `POST /api/batches`, `DELETE /api/batches/{batch_code}`, `POST /api/vehicles`, `POST /api/farms` |
| Comparison & Benchmark | `GET /api/compare`, `POST /api/benchmark/run`, `GET /api/benchmark/latest` |
| Agents, Voice & Dispatch | `POST /api/agent/command`, `POST /api/agent/live`, `GET /api/agent/runs`, `GET /api/agent/runs/{run_id}`, `POST /api/voice/transcribe`, `POST /api/voice/speak`, `POST /api/dispatch/telegram/{vehicle_code}`, `GET /api/sms-preview/{batch_code}` |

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

All **34 / 34** automated pytest tests cover shelf-life physics, capacity constraints, unique batch assignment, seed determinism, completed-stop preservation on re-plan, strict approval gating, inventory/trip editing commands, and 15 EN/HI/Hinglish agent command routing tests.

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
│   │   ├── pdf_export.py    # Pure-Python A4 Driver Trip Sheet PDF generator
│   │   ├── planner.py       # OR-Tools PDP + rescue + Last Safe Action + ₹ saved
│   │   ├── schemas.py       # Pydantic API models
│   │   ├── seed.py          # Indore farms, 7 crops, 4 vehicles, 18 batches
│   │   ├── shelf_life.py    # Q10 + chilling-limit physics + weather band
│   │   ├── simulation.py    # Live sim, shocks, Judge Mode, approval gate
│   │   ├── telegram_dispatch.py # Telegram Bot API driver PDF + route push
│   │   ├── travel.py        # Distance × 1.3 / speed + traffic noise
│   │   └── voice.py         # faster-whisper STT fallback
│   ├── tests/               # 34 pytest checks
│   ├── requirements.txt     # Lean Vercel serverless deps
│   └── requirements-local.txt # Full local stack (OR-Tools, CrewAI, Whisper)
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── AgentRoom.tsx             # 3-agent Copilot panel + trace
│       │   ├── AuthGate.tsx              # Supabase Login / Sign Up + Guest mode
│       │   ├── CompareView.tsx           # Strategy attribution + 50-run benchmark
│       │   ├── ControlTower.tsx          # Main KPIs, disruptions, crates, inspector
│       │   ├── FloatingTruckChatbot.tsx  # Bottom-right mini-truck Copilot trigger
│       │   ├── GoogleMapCanvas.tsx       # Google Maps Platform AdvancedMarker view
│       │   ├── LiveVoiceAgentModal.tsx   # Hands-free real-time Live Voice Agent
│       │   ├── LivingWorldMap.tsx        # Animated SVG Indore corridor & warehouse
│       │   ├── ManualFleetPlanner.tsx    # Bottom Plan-tab truck & trip planner
│       │   ├── ManualInventoryPlanner.tsx # Bottom Warehouses-tab batch planner
│       │   ├── MapCanvas.tsx             # Google Maps / Leaflet wrapper
│       │   ├── PlanView.tsx              # Truck filter, Driver PDF, timelines, ₹ saved
│       │   ├── TruckRouteMap.tsx         # Per-truck Google Maps / Leaflet route map
│       │   ├── VoiceBar.tsx              # Gemini neural TTS + Web Speech fallback
│       │   └── WarehouseView.tsx         # Rau Cold Store status & compat matrix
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
