@echo off
rem Builds dist\BodyDouble.exe, one file that runs on 64-bit Windows without Python.
cd /d "%~dp0"
venv\Scripts\python -m pip install -q -r requirements.txt pyinstaller==6.16.0 || exit /b 1
venv\Scripts\python -m PyInstaller --noconfirm --clean --onefile --console --name BodyDouble --add-data "characters.html;." --add-data "licenses;licenses" --collect-data mediapipe --collect-binaries mediapipe --copy-metadata mediapipe --copy-metadata opencv-python --copy-metadata numpy --copy-metadata cv2-enumerate-cameras --exclude-module jax --exclude-module jaxlib --exclude-module scipy --exclude-module tkinter server.py
