# FreshRoute — Perishable Logistics Control Tower (NEXATHON 2026 PS-15)

FreshRoute reduces fresh-produce spoilage across the Indore farm-to-mandi corridor by combining a **Q10 + chilling-injury shelf-life engine**, **Google OR-Tools pickup-and-delivery routing** (with serverless Python VRP fallback), **multi-option rescue optimization**, **3-agent shared-memory orchestration**, **approval-gated re-planning**, **Google Maps Platform**, **strategy-synced Driver PDF Trip Sheets**, and **2-PDF-per-driver Telegram dispatch** inside a glassmorphic **Living Produce Control Tower**.

- **Live Deployment:** [https://freshroute-ecru.vercel.app](https://freshroute-ecru.vercel.app) *(Vercel Services: Vite frontend + FastAPI backend)*
- **API Docs (Swagger):** `/docs` (local: `http://127.0.0.1:8000/docs`)
- **Database:** SQLite locally (`freshroute.db`) · PostgreSQL-ready via `DATABASE_URL` (Supabase Postgres schema ready with RLS enabled)

> **Core rule:** LLM agents never compute shelf life or routes themselves. Every rupee, kg, %, and hour shown on screen, exported to PDF, or spoken aloud comes directly from the deterministic Python engine (`shelf_life.py`, `planner.py`, `simulation.py`). Fixed random seed (`42`) reproduces the exact same scenario every time.

---

## Key Features

### 1. Login, Sign Up & Instant Demo Gate (`AuthGate.tsx`)
- Full-screen glassmorphic entry gate over the farm-to-mandi background before entering the Control Tower.
- **Login / Sign Up** powered by **Supabase Auth** (`emailRedirectTo: window.location.origin`), with automatic local browser fallback when Supabase env vars aren't configured.
- One-click **Demo — Enter Live Control Tower** button for judges and instant testing.
- Direct driver links (`/driver/TRK-1`, etc.) bypass the login gate so drivers can open their mobile route view without an account.
- **Sign Out / Exit Demo** button in the top-right header.

### 2. Glassmorphic Living Control Tower UI
- **Animated SVG World (`LivingWorldMap.tsx`)**: Farm-to-mandi corridor (Sanwer, Depalpur, Hatod, Betma, Mhow, Dewas → **Choithram Mandi**, **Rau Cold Store**, **Vijay Nagar Local Mart**, **Pithampur Kitchens**) with live truck movement, delay/breakdown visuals, waving farmers, and cold-store status.
- **Real Map Toggle (`MapCanvas.tsx` / `GoogleMapCanvas.tsx`)**: Switch seamlessly between the animated SVG world and a real map — uses **Google Maps Platform** (`@vis.gl/react-google-maps` + `AdvancedMarker`) when `VITE_GOOGLE_MAPS_API_KEY` is set, or falls back to OpenStreetMap (Leaflet).
- **Risk-Ranked Produce Batches**: Fresh / Sweating / Wilted risk indicators, remaining hours, urgency ranking, and bilingual Farmer SMS previews.

### 3. Deterministic Engine & Rescue Optimizer
- **Q10 + Chilling-Injury Physics (`shelf_life.py`)**: 5-minute integration steps using $L(T) = L_{\text{ref}} \cdot Q_{10}^{(T_{\text{ref}} - T)/10}$. Below a crop's chilling limit (e.g., banana 13°C, tomato 10°C, potato 7°C), shelf life decays **faster**.
- **OR-Tools PDP Routing (`planner.py`)**: Multi-trip routing enforcing vehicle capacity and soft deadlines weighted by `kg × price`, with a pure-Python VRP fallback (`python_vrp_solver`) on lean serverless deploys.
- **Multi-Option Rescue**: For batches that cannot safely reach Choithram Mandi, picks the highest-recovery option across **Rau Cold Store (3.5°C)**, **secondary local buyers** (Vijay Nagar 72%, Pithampur 64%), or a **later trip** — respecting capacity, chilling limits, and ethylene compatibility.
- **Fair Strategy Comparison**: Compares **FIFO**, **FEFO**, **FreshRoute (Priority Only)**, and **FreshRoute (Priority + Rescue)** on **both spoilage (kg / ₹ loss) and delivery time (avg & high-risk harvest-to-delivery hours)** under identical fleet and shock conditions.

### 4. Dedicated Screens
| Screen | Purpose |
|---|---|
| **Login / Sign Up / Demo** | Entry authentication gate (Supabase Auth + local fallback + 1-click Demo) |
| **Control Tower** | KPIs, animated/real map toggle, delay/temp/cold-room shocks, No-Sensor Mode, risk-ranked batches, decision log |
| **Plan** | Truck filter bar, route map + trip stop flow cards, **Telegram**, **Copy**, **Driver View**, **Download Driver PDF**, load vs capacity chart, ₹ saved per decision, and **Manual Fleet & Trip Planner** |
| **Driver View (`/driver/TRK-1`)** | Mobile-first auto-refreshing route view with 1-tap Google Maps navigation, cargo details, and versioned PDF download |
| **Warehouses** | Live **Rau Cold Store** status, batch-by-batch **chilling/ethylene compatibility matrix**, and **Manual Inventory & Trip Planner** |
| **Compare** | Gain attribution vs FIFO/FEFO, delivery-time comparison, and **50-scenario honest benchmark** reporting how often FreshRoute loses |

### 5. 3-Agent Shared-Memory Copilot & Live Voice
- **Floating `FreshRoute Copilot` (`FloatingTruckChatbot.tsx` + `AgentRoom.tsx`)**: Bottom-right mini-truck trigger opens a vertical copilot panel with 3 coordinated agents (**Orchestrator**, **Fleet & Route**, **Cold-Chain**), `EN` / `HI` toggle (replies in Hindi even when asked in English), KPI pills, collapsible trace, quick prompts, and hold-to-talk mic.
- **Simple, Scannable Strategy Replies**: Every disruption returns a concise strategy line, **1-line updated route per truck** (showing exact `from TRK-X` swaps), loss / safe % / savings vs FIFO, and an inline **Approval Required** banner.
- **Approval Gate & Double-Click Lock**: Agents only propose — nothing applies until **Approve** is clicked. The button locks immediately (`Applying...`) with an in-flight guard (`actionBusyRef`) so rapid clicks never trigger duplicate approvals. On Vercel serverless, `approve_proposed_plan` also supports safe materialization of the submitted proposal snapshot (`_materialize_external_plan`) and runs the 3-agent crew synchronously so responses never drop.
- **Top-Bar `Live` Voice Agent (`LiveVoiceAgentModal.tsx`)**: Real-time hands-free voice Q&A grounded in live inventory, trucks, and trips (`POST /api/agent/live`), plus neural female TTS (`gemini-2.5-flash-preview-tts`, `Aoede`) with browser fallback.

### 6. Strategy-Synced Driver PDFs & Telegram Dispatch
- **Always-Fresh Driver PDFs (`pdf_export.py` + `POST /api/plan/driver-pdf`)**: Pure-Python A4 PDF generator includes the **Strategy**, **Approval Status** (`[APPLIED]` / `[PROPOSED]`), **Expected Loss (₹)**, **Safe (%)**, **Recovered (₹)**, and every stop's cargo/ETA/next destination. Downloads use `POST /api/plan/driver-pdf` from the active on-screen plan with `Cache-Control: no-store` and versioned filenames (`FreshRoute_{TRK}_Trip_Sheet_v{ver}.pdf`).
- **2-PDF-Per-Driver Telegram Dispatch (`telegram_dispatch.py`)**: On **Approve** (and manual truck Telegram buttons), each configured driver receives:
  1. **Their specific PDF** (`FreshRoute_{TRK}_Trip_Sheet_v{ver}.pdf`) with stop-by-stop driver text.
  2. **The All-Trucks PDF** (`FreshRoute_All_Trucks_Trip_Sheet_v{ver}.pdf`) with fleet summary text (deduplicated once per distinct `chat_id`).
- **Smart Protection**: Route-signature deduplication (without version bias, 120s window) prevents duplicate sends while guaranteeing new PDFs send whenever strategy or routes change. Placeholder IDs (e.g. `PLACEHOLDER_TRK3`, `PLACEHOLDER_TRK4`) and `403 Forbidden` (unstarted bot) chats are skipped cleanly without errors or delays.

---

## Architecture

```mermaid
flowchart LR
  subgraph UI["Frontend (React + TypeScript + Vite + Tailwind)"]
    AUTHUI["AuthGate<br/>(Login / Sign Up / Demo)"]
    CT["Control Tower<br/>(LivingWorldMap + Google/OSM Map)"]
    PL["Plan View<br/>(Route Picture + Driver PDF + Telegram)"]
    WH["Warehouses View<br/>(Rau Cold Store + Compat Matrix)"]
    CM["Compare View<br/>(Spoilage + Delivery Time + 50-Run Benchmark)"]
    BOT["Floating FreshRoute Copilot<br/>(3-Agent Strip + Live Voice)"]
  end

  subgraph API["Backend (Python 3.12 + FastAPI)"]
    REST["REST API (/api/*, /docs)"]
    PDF["pdf_export.py<br/>(Versioned A4 Strategy PDFs)"]
    TG["telegram_dispatch.py<br/>(2-PDF/Driver + Dedup)"]
    VOICE["faster-whisper STT Fallback"]
  end

  subgraph AI["3-Agent Orchestrator (Gemini 3 Flash)"]
    ROUTER["EN/HI/Hinglish<br/>Rule Matcher (0 LLM)"]
    CREW["Shared-Memory Crew<br/>Orchestrator ↔ Cold-Chain ↔ Fleet & Route"]
    GUARD["Code Guardrails<br/>(Capacity / Chilling / Ethylene / Numbers)"]
  end

  subgraph ENGINE["Deterministic Engine (No LLM Math)"]
    Q10["Q10 + Chilling-Limit<br/>5-min Shelf-Life Physics"]
    OR["OR-Tools PDP (local)<br/>+ Python VRP Fallback (Vercel)"]
    SIM["SimulationManager<br/>+ Approval Gate + Judge/No-Sensor"]
  end

  DB[("SQLite (local / Vercel /tmp)<br/>or PostgreSQL / Supabase")]
  AUTH["Supabase Auth (JWT)"]

  AUTHUI --> AUTH
  UI --> REST
  REST --> AUTH & VOICE & PDF & TG & ROUTER & SIM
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

REM 2. Configure backend\.env and frontend\.env.local
REM    See backend\.env.example and frontend\.env.example

REM 3. Start FreshRoute on http://127.0.0.1:8000 (API docs at /docs)
run.bat
```

### Environment Variables

**Backend (`backend/.env` / Vercel Production)**
- `DATABASE_URL` — `sqlite:///./freshroute.db` (default locally) or a PostgreSQL / Supabase Transaction Pooler URI for persistent shared state across Vercel serverless instances
- `GEMINI_API_KEY` — Gemini API key (server-side only)
- `GEMINI_4_API_KEY` — optional separate key for the Live Voice Agent
- `FRESHROUTE_LLM_MODEL` — defaults to `gemini/gemini-3-flash-preview`
- `TELEGRAM_BOT_TOKEN` — Telegram Bot API token
- `TELEGRAM_DEFAULT_CHAT_ID` — fallback chat ID for `ALL` / unmapped trucks
- `TELEGRAM_DRIVER_CHATS` — JSON map of truck code → chat ID (supports placeholders until linked), e.g.:
  ```json
  {"TRK-1":"8406088353","TRK-2":"8655769246","TRK-3":"PLACEHOLDER_TRK3","TRK-4":"PLACEHOLDER_TRK4"}
  ```
- `CREWAI_TRACING_ENABLED=false`, `CREWAI_DISABLE_TELEMETRY=true`
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` — optional server-side token verification (`/api/auth/me`)
- `ORTOOLS_TIME_LIMIT_SECONDS=5`, `AGENT_ORTOOLS_TIME_LIMIT_SECONDS=2`

**Frontend (`frontend/.env.local` / Vercel Production)**
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase Auth client (never use `service_role` in frontend)
- `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_MAP_ID` — enables Google Maps JS API (`DEMO_MAP_ID` default)

> **Supabase Auth Setup:** In **Authentication → URL Configuration**, set **Site URL** to `https://freshroute-ecru.vercel.app` and add `https://freshroute-ecru.vercel.app/**` and `http://127.0.0.1:8000/**` to **Redirect URLs**.

> **Vercel Deploy Note:** `backend/requirements.txt` contains the lean serverless dependency set to stay under Vercel's 225 MB limit (using direct Gemini REST + Python VRP fallback). `backend/requirements-local.txt` installs the full local stack (`ortools`, `crewai`, `faster-whisper`) via `setup.bat`.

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
| Agents, Voice & Dispatch | `POST /api/agent/command`, `POST /api/agent/live`, `GET /api/agent/runs`, `GET /api/agent/runs/{run_id}`, `POST /api/voice/transcribe`, `POST /api/voice/speak`, `POST /api/dispatch/telegram/{vehicle_code}`, `GET /api/sms-preview/{batch_code}` |

---

## 3-Minute Demo Flow
1. Click **Demo — Enter Live Control Tower** (or sign in via Supabase Auth).
2. Show **Control Tower** (Indore farms, ambient heat, live shelf-life countdown, risk-ranked batches).
3. Trigger **`TRK-2` delay** → open **FreshRoute Copilot** → review the concise strategy & per-truck updated routes.
4. Click **Approve** → driver-specific + All-Trucks strategy PDFs dispatch via Telegram.
5. Open **Compare** (spoilage kg + delivery time vs FIFO/FEFO) and **Plan** (truck route picture + fresh Driver PDF download).

---

## Running Tests & Terminal Comparison

```powershell
$env:PYTHONPATH = "backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
backend\.venv\Scripts\python.exe -m app.cli_compare
```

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
│   │   ├── agents/          # 3-agent orchestrator, router, tools, guardrails
│   │   ├── benchmark.py     # 50-scenario fair benchmark runner
│   │   ├── cli_compare.py   # Terminal FIFO / FEFO / FreshRoute report
│   │   ├── config.py        # Env settings, Vercel /tmp guard, log redaction
│   │   ├── database.py      # SQLAlchemy engine & SQLite WAL/busy_timeout
│   │   ├── main.py          # FastAPI routes, PDF/Telegram endpoints, static serve
│   │   ├── models.py        # Relational schema (plans, stops, batches, runs...)
│   │   ├── pdf_export.py    # Pure-Python A4 strategy & driver trip PDF generator
│   │   ├── planner.py       # OR-Tools PDP + Python VRP fallback + rescue
│   │   ├── schemas.py       # Pydantic API models
│   │   ├── seed.py          # Indore farms, 7 crops, 4 vehicles, 18 batches
│   │   ├── shelf_life.py    # Q10 + chilling-limit physics + weather band
│   │   ├── simulation.py    # Live sim, shocks, Judge Mode, approval gate
│   │   ├── telegram_dispatch.py # 2-PDF/driver dispatch, dedup, placeholder guard
│   │   ├── travel.py        # Distance × 1.3 / speed + traffic noise
│   │   └── voice.py         # faster-whisper STT fallback
│   ├── tests/               # Automated pytest suite
│   ├── requirements.txt     # Lean Vercel serverless deps
│   └── requirements-local.txt # Full local stack (OR-Tools, CrewAI, Whisper)
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── AgentRoom.tsx             # 3-agent Copilot panel + trace + approval
│       │   ├── AuthGate.tsx              # Full-screen Login / Sign Up + Demo gate
│       │   ├── CompareView.tsx           # Spoilage, delivery time & 50-run benchmark
│       │   ├── ControlTower.tsx          # KPIs, disruptions, crates, inspector
│       │   ├── DriverView.tsx            # Mobile driver route view (/driver/:truck)
│       │   ├── FloatingTruckChatbot.tsx  # Bottom-right mini-truck Copilot trigger
│       │   ├── GoogleMapCanvas.tsx       # Google Maps Platform AdvancedMarker view
│       │   ├── LiveVoiceAgentModal.tsx   # Hands-free real-time Live Voice Agent
│       │   ├── LivingWorldMap.tsx        # Animated SVG Indore corridor & warehouse
│       │   ├── ManualFleetPlanner.tsx    # Bottom Plan-tab truck & trip planner
│       │   ├── ManualInventoryPlanner.tsx # Bottom Warehouses-tab batch planner
│       │   ├── MapCanvas.tsx             # Google Maps / Leaflet wrapper
│       │   ├── PlanView.tsx              # Truck filter, PDF, Telegram, timelines
│       │   ├── TruckRouteMap.tsx         # Per-truck Google Maps / Leaflet route map
│       │   ├── VoiceBar.tsx              # Gemini neural TTS + Web Speech fallback
│       │   └── WarehouseView.tsx         # Rau Cold Store status & compat matrix
│       ├── lib/supabase.ts               # Supabase browser client
│       ├── utils/driverDispatch.ts       # Versioned PDF POST download & copy helpers
│       ├── App.tsx                       # Auth gate, header, tabs, action locks
│       └── api.ts / types.ts             # Typed API client & formatters
├── docs/
│   ├── EXPLAIN.md           # Simple-English guide to model, optimizer & agents
│   └── PITCH.md             # 3-min demo script, 10 judge Q&As & scale-up path
├── setup.bat                # One-time Windows setup
├── run.bat                  # Single-port local launcher
└── vercel.json              # Vercel Services config (frontend + backend)
```

---

## Documentation
- [docs/EXPLAIN.md](docs/EXPLAIN.md) — Shelf-life model, optimiser, 3-agent architecture & voice in simple English
- [docs/PITCH.md](docs/PITCH.md) — 3-minute demo script, 10 judge Q&As, limitations & scale-up path
