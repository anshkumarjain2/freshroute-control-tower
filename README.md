# FreshRoute — Perishable Logistics, OR-Tools & CrewAI Control Tower (NEXATHON 2026 PS-15)

FreshRoute reduces fresh-produce spoilage by combining a **Q10 + chilling-injury shelf-life engine**, **Google OR-Tools pickup-and-delivery routing**, **rescue optimization**, **CrewAI Flow multi-agent orchestration (Gemini 3.6 Flash)**, **approval-gated re-planning**, and **bilingual English/Hindi/Hinglish voice control**.

Core engine, planner, UI, offline vector map, rule-based commands, approval gate, and local `faster-whisper` voice all work **offline after setup**. Only online Gemini LLM calls and browser Web Speech use internet.

## Architecture

```mermaid
flowchart LR
  subgraph UI["Frontend (React + TS + Vite + Tailwind)"]
    CT["Control Tower<br/>(Offline Map + Agent Room + Voice)"]
    PL["Plan View<br/>(Baseline vs Active vs Proposed)"]
    CM["Compare View<br/>(Attribution + 50-Run Benchmark)"]
  end

  subgraph API["Backend (Python 3.12 + FastAPI)"]
    REST["REST API (/api/*, /docs)"]
    VOICE["faster-whisper<br/>Offline STT Fallback"]
  end

  subgraph AI["CrewAI Flow Orchestrator (Gemini 3.6 Flash)"]
    ROUTER["EN/HI/Hinglish<br/>Rule Matcher (0 LLM)"]
    CREW["5-Agent Sequential Crew<br/>Risk → Planner → Rescue → Auditor → Communicator"]
    GUARD["Code Guardrails<br/>(Capacity / Chilling / Ethylene / Numbers)"]
  end

  subgraph ENGINE["Deterministic Engine (No LLM Math)"]
    Q10["Q10 + Chilling-Limit<br/>5-min Shelf-Life Physics"]
    OR["OR-Tools PDP (5s / 2s cap)<br/>+ Greedy Fallback"]
    SIM["SimulationManager<br/>+ Approval Gate"]
  end

  DB[("SQLite (default) or<br/>PostgreSQL via DATABASE_URL<br/>11 Tables + FKs")]

  CT & PL & CM --> REST
  REST --> VOICE & ROUTER & SIM
  ROUTER -->|direct cmd| SIM
  ROUTER -->|disruption| CREW
  CREW --> GUARD --> SIM
  SIM --> Q10 & OR
  SIM & CREW --> DB
```

## Quick Start (Windows)

```bat
REM 1. One-time setup (Python 3.12 venv, pinned CrewAI/OR-Tools/Whisper, offline UI build)
setup.bat

REM 2. Optional: edit backend\.env to add GEMINI_API_KEY for online CrewAI (Gemini 3.6 Flash)
REM    Without a key, FreshRoute cleanly runs in "Offline mode" with rule-based commands + templates.

REM 3. Start FreshRoute on http://127.0.0.1:8000 (API Docs at /docs)
run.bat
```

## 5-Step Live Demo Script
1. `"What is most at risk right now?"`
2. `"Truck 2 do ghante late hai"` *(proposes v2; agents run live in Agent Room)*
3. `"Why did you suggest that change?"`
4. `"Haan, plan apply karo"` *(explicit user approval applies v2!)*
5. `"FIFO se compare karo"` *(switches to Compare tab)*

## Running Tests & Terminal Comparison
```powershell
$env:PYTHONPATH = "backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
backend\.venv\Scripts\python.exe -m app.cli_compare
```

## Verified 50-Scenario Benchmark (Mixed May/December, Seed 100)
| Strategy | Avg Loss (₹) | Avg Spoiled (kg) | Safe % |
|---|---:|---:|---:|
| **FIFO** | ₹98,384 | 1,790.1 kg | 66.7% |
| **FEFO** | ₹72,884 | 1,451.7 kg | 68.7% |
| **FreshRoute (Priority Only)** | ₹68,880 | — | — |
| **FreshRoute (Full + Rescue)** | **₹66,123** | **1,262.9 kg** | **71.1%** |

- Avg savings vs FIFO: **₹32,260/day** (₹29,503 priority + ₹2,757 rescue)
- Honest failure count: FreshRoute lost **`2 / 50`** vs FIFO and **`10 / 50`** vs FEFO.

## Documentation
- [docs/EXPLAIN.md](docs/EXPLAIN.md) — Shelf-life model, optimiser, CrewAI agents & voice in simple English
- [docs/PITCH.md](docs/PITCH.md) — 3-minute demo script, 10 judge Q&As, limitations & scale-up path
