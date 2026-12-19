@echo off
REM LastMile AI - setup checker. Double-click, then send the contents of lastmile-check.txt.
cd /d "%~dp0"
set OUT=%~dp0lastmile-check.txt
echo LastMile AI setup check > "%OUT%"
echo Date: %DATE% %TIME% >> "%OUT%"
echo Folder: %CD% >> "%OUT%"
echo. >> "%OUT%"

echo [1] Project files >> "%OUT%"
if exist "lastmile-backend\main.py" (echo   backend folder: OK >> "%OUT%") else (echo   backend folder: MISSING - this file must be in the project folder >> "%OUT%")
if exist "lastmile-frontend\package.json" (echo   frontend folder: OK >> "%OUT%") else (echo   frontend folder: MISSING >> "%OUT%")
if exist "lastmile-frontend\src\pages\AwwApp.jsx" (echo   latest code: OK >> "%OUT%") else (echo   latest code: OLD - run git pull >> "%OUT%")

echo [2] Python >> "%OUT%"
python --version >> "%OUT%" 2>&1
if errorlevel 1 echo   PROBLEM: Python not found. Install from python.org and tick "Add python.exe to PATH". >> "%OUT%"
python -c "import fastapi, uvicorn, pandas, sklearn; print(\"  python packages: OK\")" >> "%OUT%" 2>&1
if errorlevel 1 echo   PROBLEM: Python packages missing. Run: python -m pip install -r lastmile-backend\requirements.txt >> "%OUT%"

echo [3] Node.js >> "%OUT%"
node --version >> "%OUT%" 2>&1
if errorlevel 1 echo   PROBLEM: Node.js not found. Install the LTS version from nodejs.org. >> "%OUT%"
node -e "const [a,b]=process.versions.node.split(\".\").map(Number); const ok=(a===20&&b>=19)||(a===22&&b>=12)||a>22; console.log(ok?\"  node version: OK\":\"  PROBLEM: Node \"+process.versions.node+\" is too old. Install Node 22 LTS from nodejs.org.\")" >> "%OUT%" 2>&1
if exist "lastmile-frontend\node_modules" (echo   frontend packages: installed >> "%OUT%") else (echo   frontend packages: not installed yet ^(start-lastmile.bat installs them^) >> "%OUT%")

echo [4] Running servers >> "%OUT%"
netstat -ano | findstr /R /C:":8000 .*LISTENING" >nul && (echo   backend port 8000: RUNNING >> "%OUT%") || (echo   backend port 8000: NOT RUNNING >> "%OUT%")
netstat -ano | findstr /R /C:":5173 .*LISTENING" >nul && (echo   frontend port 5173: RUNNING >> "%OUT%") || (echo   frontend port 5173: NOT RUNNING >> "%OUT%")
curl -s -m 5 http://localhost:8000/api/health >> "%OUT%" 2>&1
echo. >> "%OUT%"

type "%OUT%"
echo.
echo Saved to lastmile-check.txt. Please send its contents to Claude.
pause
