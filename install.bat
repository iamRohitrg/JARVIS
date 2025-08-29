@echo off
echo Installing Jarvis AI Assistant Dependencies...
echo.

echo Checking Python installation...
python --version
if %errorlevel% neq 0 (
    echo ERROR: Python is not installed or not in PATH
    echo Please install Python 3.7 or higher from https://python.org
    pause
    exit /b 1
)

echo.
echo Installing required packages...
pip install -r requirements.txt

if %errorlevel% neq 0 (
    echo ERROR: Failed to install dependencies
    echo Please check your internet connection and try again
    pause
    exit /b 1
)

echo.
echo Installation completed successfully!
echo.
echo You can now run Jarvis AI by:
echo 1. Double-clicking start_jarvis.bat
echo 2. Or running: python jarvis_enhanced.py
echo.
pause



