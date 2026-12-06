@echo off
chcp 65001 >nul
title ATC Kule ve Ground Radar Simulatoru - Sunucu
cd /d "%~dp0"

echo ==============================================================
echo   ATC KULE VE GROUND RADAR SIMULATORU BASLATILIYOR...
echo ==============================================================

:: Eger 3400 portu henuz dinlenmiyorsa arka planda Node.js sunucusunu baslat
netstat -ano | findstr ":3400 " | findstr "LISTENING" >nul
if %errorlevel% neq 0 (
    start "ATC Simulator Server" /min cmd /c "node server.js"
    timeout /t 1 /nobreak >nul
)

:: Uygulama penceresi (App Mode) olarak ac (Edge veya Chrome varsa adres cubugusuz masaustu uygulamasi gibi acar)
where msedge >nul 2>nul
if %errorlevel% equ 0 (
    start "" msedge --app=http://localhost:3400
    exit /b 0
)

where chrome >nul 2>nul
if %errorlevel% equ 0 (
    start "" chrome --app=http://localhost:3400
    exit /b 0
)

start "" http://localhost:3400
