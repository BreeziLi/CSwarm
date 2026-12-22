@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "CODEX_HOME=%USERPROFILE%\.codex-swarm\profile"
if defined CODEX_SWARM_HOME set "CODEX_HOME=%CODEX_SWARM_HOME%\profile"
set "CODEX_API_KEY="
set "OPENAI_API_KEY="
echo Sign in to a separate local CSwarm profile.
echo %CODEX_HOME%
if not exist "%CODEX_HOME%" mkdir "%CODEX_HOME%"
call codex login
pause
