@echo off
chcp 65001 >nul
cd /d "%~dp0"

netstat -ano | findstr ":3400 " | findstr "LISTENING" >nul
if %errorlevel% neq 0 (
    start "ATC Simulator Server" /min cmd /c "node server.js"
    timeout /t 1 /nobreak >nul
)

where msedge >nul 2>nul
if %errorlevel% equ 0 (
    start "" msedge --app=http://localhost:3400/radar
    exit /b 0
)
start "" http://localhost:3400/radar
