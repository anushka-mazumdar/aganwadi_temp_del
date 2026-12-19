@echo off
REM LastMile AI - start backend and frontend on this PC (Windows)
REM Double-click this file. Two windows open; keep them open while using the app.
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python is not installed. Install it from https://www.python.org/downloads/
  echo During install, tick "Add python.exe to PATH". Then run this file again.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org/
  echo Then run this file again.
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)"
if errorlevel 1 (
  echo Your Node.js version is too old for this project. Install Node 22 LTS from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

echo Starting backend on http://localhost:8000 ...
start "LastMile AI - Backend" /D "%~dp0lastmile-backend" cmd /k "python -m pip install -r requirements.txt && python -m uvicorn main:app --reload --port 8000"

echo Starting frontend on http://localhost:5173 ...
start "LastMile AI - Frontend" /D "%~dp0lastmile-frontend" cmd /k "npm install && npm run dev"

echo.
echo The first start installs packages and can take a few minutes.
echo Your browser will open in 60 seconds. If the page does not load yet, wait and press Refresh.
timeout /t 60
start "" http://localhost:5173
