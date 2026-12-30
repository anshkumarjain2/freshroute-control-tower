# Contributing to FreshRoute

Thank you for your interest in contributing to **FreshRoute**! We welcome bug reports, documentation improvements, shelf-life parameter calibrations, routing enhancements, and UI/accessibility fixes.

---

## Development Setup

### Prerequisites
- **Python 3.12+**
- **Node.js 18+** (with `npm`)
- **Git**

### 1. Clone and Configure Environment

```bash
git clone https://github.com/anshkumarjain2/freshroute-control-tower.git
cd freshroute-control-tower
```

Copy the example environment files (never commit `.env` or `.env.local`):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

FreshRoute works out of the box with local SQLite (`freshroute.db`) and deterministic offline rule routing even without external API keys.

### 2. Backend Setup

**Windows:**
Run `setup.bat` for a one-time setup, or manually:

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements-local.txt
```

> **Note:** For lightweight testing without CrewAI/Whisper, you can install `backend/requirements-vercel.txt` + `pytest` (or `backend/requirements.txt` + `pytest` to test the pure-Python VRP fallback).

### 3. Frontend Setup

```bash
cd frontend
npm install
```

### 4. Running Locally

Start the backend API (from `backend/` with `PYTHONPATH=.`):

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Start the frontend dev server (from `frontend/`):

```bash
npm run dev
```

Or build the frontend once (`npm run build`) and serve both UI and API from `http://127.0.0.1:8000`.

---

## Testing & Verification

Before opening a pull request, run both checks:

```bash
# Backend unit & integration tests (from repo root)
PYTHONPATH=backend python -m pytest backend/tests -v

# Frontend TypeScript check & production build
cd frontend && npm run build
```

---

## Engineering Principles

1. **Zero LLM Math:** Shelf life, remaining hours, route ETAs, spoiled kg, and ₹ loss must always be computed deterministically in Python (`shelf_life.py`, `planner.py`, `simulation.py`) — never by an LLM.
2. **Human-in-the-Loop Safety:** Disruptions and AI proposals must create a `proposed` plan; never auto-apply route changes without explicit approval.
3. **Fair Benchmarking:** Comparisons across FIFO, FEFO, Priority-Only, and FreshRoute must evaluate identical fleets, capacities, and noisy actuals.
4. **No Secrets in Code:** Never commit `.env` files, API keys, Telegram bot tokens, chat IDs, or Supabase `service_role` keys.

---

## Pull Request Process

1. Fork the repository and create a feature branch from `main` (e.g., `feat/my-improvement` or `fix/issue-name`).
2. Keep changes focused and well-tested; add or update `pytest` cases for backend changes.
3. Ensure `pytest` and `npm run build` pass cleanly.
4. Open a Pull Request describing the motivation, changes, and test results.
