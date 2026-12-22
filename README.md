# FreshRoute — Perishable Produce Logistics & Rescue Control Tower

FreshRoute is an offline-capable, hackathon-ready prototype that cuts fresh-produce spoilage by planning deliveries and rescues around **estimated remaining shelf life (Q10 + chilling injury)**, **vehicle capacity**, **ethylene compatibility**, and **live disruptions**.

Built for the **Indore agricultural corridor** (Sanwer, Depalpur, Hatod, Betma, Mhow, Dewas -> Choithram Mandi, Rau Cold Store, Vijay Nagar Local Mart, Pithampur Kitchens).

## Architecture

```mermaid
flowchart LR
  subgraph UI["Frontend (React + TS + Vite + Tailwind)"]
    CT["Control Tower<br/>(Offline Vector/Leaflet Map)"]
    PL["Plan View<br/>(Before/After Timeline)"]
    CM["Compare View<br/>(Attribution + 50-Run Benchmark)"]
  end

  subgraph API["Backend (FastAPI + Pydantic)"]
    REST["REST API (/api/*, /docs)"]
    SIM["SimulationManager<br/>(Live Clock & Shocks)"]
    BENCH["50-Scenario Benchmark"]
  end

  subgraph ENGINE["Optimization & Physics Engine"]
    Q10["Q10 + Chilling-Limit<br/>5-min Shelf-Life Model"]
    OR["Google OR-Tools PDP<br/>(5s cap + Greedy Fallback)"]
    RES["Rescue Selector<br/>(Cold Store / Buyers / Later Trip)"]
  end

  DB[("SQLite (default) or<br/>PostgreSQL via DATABASE_URL<br/>9 Normalized Tables")]

  CT & PL & CM --> REST
  REST --> SIM & BENCH
  SIM & BENCH --> Q10 & OR & RES
  SIM & BENCH --> DB
```

## Key Features
- **Exact Q10 + Chilling-Injury Model** (`5-min` steps): Below a crop's chilling limit (e.g., banana `<13°C`, tomato `<10°C`, potato `<7°C`), life is used up **faster**, not slower.
- **Fair Strategy Comparison**: Identical fleet (2 refrigerated + 2 open, 4,200 kg cap), cold store, secondary buyers, forecasts, and seeded noisy actuals across **FIFO**, **FEFO**, **FreshRoute (Priority Only)**, and **FreshRoute (Full)**.
- **Real Rescue Logic**: Evaluates Rau Cold Store (`3.5°C`, 2,200 kg cap, ethylene + chilling checked), Vijay Nagar Local Mart (`72%`), and Pithampur Kitchens (`64%`), picking whichever recovers the most rupees.
- **Live Shock Re-Planning**: Buttons for **Delay Truck 2 (+65 min)**, **Temperature Spike (+7°C)**, and **Cold Room Failure**. Completed stops remain fixed; loaded produce stays on its assigned truck.
- **Offline After Setup**: Zero API keys, paid services, or CDN assets. Map markers & routes work even when map tiles are unavailable.
- **Bilingual Farmer SMS Preview**: Click the message icon on any batch to inspect English + Hindi pickup alerts.

## Quick Start (Windows)

```bat
REM 1. One-time setup (creates Python 3.11 venv, installs deps, builds offline UI)
setup.bat

REM 2. Start FreshRoute (serves API + UI on http://127.0.0.1:8000)
run.bat
```

- **App URL**: `http://127.0.0.1:8000`
- **API Docs (Swagger)**: `http://127.0.0.1:8000/docs`
- **One-button Demo Reset**: Click **Reset Demo** in the top bar (fixed seed `42` always reproduces the exact same demo).

### Switching to PostgreSQL
Copy `backend/.env.example` to `backend/.env` and set:
```env
DATABASE_URL=postgresql+psycopg2://freshroute:password@localhost:5432/freshroute
```

## Running Tests & Terminal Comparison
```powershell
$env:PYTHONPATH = "backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests -v
backend\.venv\Scripts\python.exe -m app.cli_compare
```

## Verified Benchmark Snapshot (50 Mixed May/December Scenarios, Seed 100)
- **FIFO avg loss**: ₹98,384 | 1,790.1 kg spoiled | 66.7% safe
- **FEFO avg loss**: ₹72,884 | 1,451.7 kg spoiled | 68.7% safe
- **FreshRoute (Priority Only)**: ₹68,880
- **FreshRoute (Full)**: **₹66,123** | **1,262.9 kg spoiled** | **71.1% safe**
- **Avg gain vs FIFO**: ₹32,260/day (₹29,503 priority + ₹2,757 rescue)
- **Honest failure count**: FreshRoute lost to FIFO in `2 / 50` runs and to FEFO in `10 / 50` runs.

## Documentation
- [docs/EXPLAIN.md](docs/EXPLAIN.md) — Shelf-life physics, fair testing & optimizer in plain English
- [docs/PITCH.md](docs/PITCH.md) — 3-minute demo script, 10 judge Q&As, limitations & scale-up path
