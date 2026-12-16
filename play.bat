@echo off
rem 3D characters that copy your movement. Close this window to stop the camera.
cd /d "%~dp0"
if not exist venv\Scripts\python.exe (
  echo First run: installing, this needs internet once...
  python -m venv venv || goto :fail
  venv\Scripts\python -m pip install -r requirements.txt || goto :fail
)
venv\Scripts\python server.py %* || goto :fail
exit /b
:fail
pause
