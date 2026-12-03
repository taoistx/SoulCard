@echo off
setlocal
title Demo Project Server - close this window to stop

py -3 -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul
if not errorlevel 1 (
  set "PROJECT_PYTHON=py -3"
  goto launch
)

python -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul
if not errorlevel 1 (
  set "PROJECT_PYTHON=python"
  goto launch
)

python3 -c "import sys; assert sys.version_info >= (3, 10)" >nul 2>nul
if not errorlevel 1 (
  set "PROJECT_PYTHON=python3"
  goto launch
)

echo Python 3.10 or newer was not found. Install Python and run this file again.
pause
exit /b 1

:launch
%PROJECT_PYTHON% -B -u "%~dp0..\demo-server.py" %*
set "PROJECT_EXIT=%ERRORLEVEL%"
if not "%PROJECT_EXIT%"=="0" pause
exit /b %PROJECT_EXIT%
