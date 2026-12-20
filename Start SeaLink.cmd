@echo off
setlocal
cd /d "%~dp0web"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or newer to run the offline website.
  pause
  exit /b 1
)
if not exist "out\network\index.html" (
  echo Build the web app first with npm ci and npm run build in the web folder.
  pause
  exit /b 1
)
echo Keep this window open while using SeaLink.
echo Open http://127.0.0.1:4411/network/ in Edge.
echo For the UDP button install Python 3.12 with the Windows py launcher.
node tests/serve.mjs --start
if errorlevel 1 pause
