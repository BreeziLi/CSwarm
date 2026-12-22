@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
if not exist "dist\swarm.html" (
  echo Build CSwarm with pnpm run build first.
  pause
  exit /b 1
)
set "OPEN_FLAG="
if "%CSWARM_NO_OPEN%"=="1" set "OPEN_FLAG=--no-open"
if "%~1"=="" (
  node dist\cli.js studio %OPEN_FLAG%
) else (
  node dist\cli.js studio --project "%~f1" %OPEN_FLAG%
)
if errorlevel 1 pause
