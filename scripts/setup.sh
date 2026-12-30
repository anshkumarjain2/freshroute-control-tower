#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "========================================================="
echo "  FreshRoute One-Time Setup (Linux / macOS)"
echo "========================================================="

PYTHON_BIN="${PYTHON_BIN:-python3}"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  echo "ERROR: Python 3.12+ not found."
  exit 1
fi

if [ ! -d "backend/.venv" ]; then
  echo "[1/4] Creating Python virtual environment..."
  "$PYTHON_BIN" -m venv backend/.venv
fi

echo "[2/4] Installing backend dependencies..."
backend/.venv/bin/python -m pip install --upgrade pip
backend/.venv/bin/pip install -r backend/requirements-local.txt

if [ ! -f "backend/.env" ]; then
  cp backend/.env.example backend/.env
  echo "Created backend/.env from backend/.env.example"
fi

echo "[3/4] Installing frontend dependencies..."
pushd frontend >/dev/null
npm install --no-audit --no-fund

echo "[4/4] Building frontend bundle..."
npm run build
popd >/dev/null

echo ""
echo "Setup complete! Run ./scripts/run.sh to start FreshRoute."
