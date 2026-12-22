@echo off
setlocal DisableDelayedExpansion
set "CODEX_HOME=%USERPROFILE%\.codex-swarm\profile"
if defined CODEX_SWARM_HOME set "CODEX_HOME=%CODEX_SWARM_HOME%\profile"
if not "%~1"=="" (
  cd /d "%~f1" || exit /b 1
)
echo Starting Codex with CSwarm ($swarm enabled)...
echo CODEX_HOME=%CODEX_HOME%
echo CWD=%CD%
call codex
if errorlevel 1 pause
