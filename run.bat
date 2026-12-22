@echo off
setlocal
echo ================================================
echo   Starting FreshRoute (Single-Port Offline Demo)
echo ================================================

cd /d "%~dp0"

if not exist "backend\.venv\Scripts\python.exe" (
  echo ERROR: Backend virtual environment not found. Run setup.bat first.
  pause
  exit /b 1
)

if not exist "frontend\dist\index.html" (
  echo Building frontend bundle...
  pushd frontend
  call npm run build
  popd
)

echo Starting FreshRoute API + UI on http://127.0.0.1:8000 ...
echo Open http://127.0.0.1:8000 in your browser (API docs at /docs)
start "" http://127.0.0.1:8000

cd backend
set PYTHONPATH=.
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
pause
