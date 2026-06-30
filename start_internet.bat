@echo off
chcp 65001 >nul 2>nul
title Novel Reader - Cloudflare Tunnel
color 0A

cd /d "%~dp0"

if not exist "%~dp0cloudflared.exe" (
  echo [ERROR] cloudflared.exe not found!
  echo Download from: https://github.com/cloudflare/cloudflared/releases
  pause
  exit /b 1
)

set PYTHON=
if exist "%USERPROFILE%\.workbuddy\binaries\python\envs\default\Scripts\python.exe" (
  set PYTHON=%USERPROFILE%\.workbuddy\binaries\python\envs\default\Scripts\python.exe
) else if exist "%USERPROFILE%\.workbuddy\binaries\python\versions\3.13.12\python.exe" (
  set PYTHON=%USERPROFILE%\.workbuddy\binaries\python\versions\3.13.12\python.exe
) else if exist "%USERPROFILE%\AppData\Local\Microsoft\WindowsApps\python.exe" (
  set PYTHON=%USERPROFILE%\AppData\Local\Microsoft\WindowsApps\python.exe
) else (
  where python >nul 2>&1
  if not errorlevel 1 set PYTHON=python
)

if not defined PYTHON (
  echo [ERROR] Python not found!
  pause
  exit /b 1
)

echo.
echo [1/2] Starting Django...
start "DjangoServer" /min cmd /c ""%PYTHON%" manage.py runserver 0.0.0.0:18345 --noreload"

timeout /t 3 /nobreak >nul

echo [2/2] Starting Cloudflare Tunnel...
echo.
echo ============================================
echo   Wait for https://xxxx.trycloudflare.com URL
echo   Copy URL to phone browser to read novels!
echo ============================================
echo.

"%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:18345

taskkill /f /fi "WINDOWTITLE eq DjangoServer*" >nul 2>&1
pause
