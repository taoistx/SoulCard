@echo off
setlocal
cd /d "%~dp0.."
where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found. Install Python and run this file again.
  pause
  exit /b 1
)
python -B node-editor\server.py --scene-editor %*
if errorlevel 1 pause
endlocal
