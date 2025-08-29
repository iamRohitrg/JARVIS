@echo off
echo Starting Jarvis AI Assistant...
echo.
echo Please ensure you have:
echo 1. Python installed
echo 2. All dependencies installed (pip install -r requirements.txt)
echo 3. Microphone connected and working
echo 4. Internet connection
echo.
pause

cd /d "%~dp0"
python jarvis_enhanced.py

pause



