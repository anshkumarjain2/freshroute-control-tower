#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -x "backend/.venv/bin/python" ]; then
  echo "ERROR: Backend virtual environment not found. Run ./scripts/setup.sh first."
  exit 1
fi

if [ ! -f "frontend/dist/index.html" ]; then
  echo "Building frontend bundle..."
  (cd frontend && npm run build)
fi

export CREWAI_TRACING_ENABLED=false
export CREWAI_DISABLE_TELEMETRY=true
export PYTHONPATH="$ROOT_DIR/backend"

echo "Starting FreshRoute API + UI on http://127.0.0.1:8000 ..."
echo "API Docs: http://127.0.0.1:8000/docs"
cd backend
exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
