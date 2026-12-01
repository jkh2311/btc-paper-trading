@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0hanine-sync.py"
  pause
  exit /b
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0hanine-sync.py"
  pause
  exit /b
)
echo Install Python 3.10 or newer from https://www.python.org/downloads/windows/
pause
