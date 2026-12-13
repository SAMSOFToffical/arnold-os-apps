@echo off
rem Starts the optional local server. Extra options are passed on, e.g. start.bat --lan
cd /d "%~dp0"
py -3 --version >nul 2>&1
if not errorlevel 1 (
  py -3 server.py %*
  goto done
)
python --version >nul 2>&1
if not errorlevel 1 (
  python server.py %*
  goto done
)
echo Python 3 was not found. Install it from python.org, or just open index.html.
:done
pause
