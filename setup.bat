@echo off
setlocal
echo ================================================
echo   FreshRoute One-Time Setup (Windows Offline Ready)
echo ================================================

cd /d "%~dp0"

echo [1/4] Checking Python 3.11...
where py >nul 2>&1
if %errorlevel%==0 (
  py -3.11 --version >nul 2>&1
  if %errorlevel%==0 (
    set PY_CMD=py -3.11
  )
)
if not defined PY_CMD (
  where python >nul 2>&1
  if %errorlevel%==0 (
    set PY_CMD=python
  ) else (
    echo ERROR: Python 3.11 not found. Install Python 3.11 and re-run setup.bat.
    pause
    exit /b 1
  )
)

echo Using Python command: %PY_CMD%
if not exist "backend\.venv\Scripts\python.exe" (
  echo [2/4] Creating Python virtual environment...
  %PY_CMD% -m venv backend\.venv
  if errorlevel 1 (
    echo ERROR: Failed to create venv.
    pause
    exit /b 1
  )
)

echo [2/4] Installing backend dependencies...
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if errorlevel 1 (
  echo ERROR: Failed to install backend packages. Note: ortools requires Python 3.11/3.12.
  pause
  exit /b 1
)

echo [3/4] Installing frontend dependencies...
pushd frontend
call npm install --no-audit --no-fund
if errorlevel 1 (
  popd
  echo ERROR: npm install failed. Ensure Node.js is installed.
  pause
  exit /b 1
)

echo [4/4] Building offline production frontend bundle...
call npm run build
if errorlevel 1 (
  popd
  echo ERROR: Frontend build failed.
  pause
  exit /b 1
)
popd

echo.
echo Setup complete! Run run.bat to start FreshRoute (works offline).
pause
