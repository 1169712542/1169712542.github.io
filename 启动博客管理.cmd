@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. Please install Node.js 20 or later.
  pause
  exit /b 1
)
if not exist "node_modules\astro\astro.js" (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node studio/server.mjs --open
if errorlevel 1 pause
