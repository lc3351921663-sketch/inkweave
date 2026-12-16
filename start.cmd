@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
    python server.py --open
    goto :eof
)

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 server.py --open
    goto :eof
)

echo.
echo   Python 3.9+ not found.
echo   Install it from https://www.python.org/downloads/ and tick "Add to PATH".
echo.
pause
