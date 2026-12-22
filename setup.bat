@echo off
setlocal
echo =========================================================
echo   FreshRoute One-Time Setup (Windows - Python 3.12 Stack)
echo =========================================================

cd /d "%~dp0"

echo [1/5] Checking Python 3.12...
set PY_CMD=
where py >nul 2>&1
if %errorlevel%==0 (
  py -3.12 --version >nul 2>&1
  if %errorlevel%==0 (
    set PY_CMD=py -3.12
  )
)
if not defined PY_CMD (
  where python >nul 2>&1
  if %errorlevel%==0 (
    set PY_CMD=python
  ) else (
    echo ERROR: Python 3.12 not found. Install Python 3.12 and re-run setup.bat.
    pause
    exit /b 1
  )
)

echo Using Python: %PY_CMD%
if not exist "backend\.venv\Scripts\python.exe" (
  echo [2/5] Creating Python 3.12 virtual environment...
  %PY_CMD% -m venv backend\.venv
  if errorlevel 1 (
    echo ERROR: Failed to create venv.
    pause
    exit /b 1
  )
)

echo [2/5] Installing pinned backend stack (CrewAI, OR-Tools, Faster-Whisper, FastAPI)...
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-local.txt
if errorlevel 1 (
  echo ERROR: Failed to install backend packages.
  pause
  exit /b 1
)

if not exist "backend\.env" (
  copy backend\.env.example backend\.env >nul
  echo Created backend\.env from .env.example (add GEMINI_API_KEY for online CrewAI).
)

echo [3/5] Pre-downloading local faster-whisper model (base) for offline voice...
backend\.venv\Scripts\python.exe -c "from faster_whisper import WhisperModel; WhisperModel('base', device='cpu', compute_type='int8'); print('Whisper model cached!')"
if errorlevel 1 (
  echo WARNING: Could not pre-download faster-whisper model (offline voice will retry later; Web Speech still works).
)

echo [4/5] Installing frontend dependencies...
pushd frontend
call npm install --no-audit --no-fund
if errorlevel 1 (
  popd
  echo ERROR: npm install failed. Ensure Node.js is installed.
  pause
  exit /b 1
)

echo [5/5] Building offline production frontend bundle...
call npm run build
if errorlevel 1 (
  popd
  echo ERROR: Frontend build failed.
  pause
  exit /b 1
)
popd

echo.
echo Setup complete! Run run.bat to start FreshRoute.
pause
