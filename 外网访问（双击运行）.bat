@echo off
chcp 65001 >nul 2>nul
title Novel Reader - Internet Access
color 0B

cd /d "%~dp0"

:: Find Python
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

if not exist "%~dp0cpolar.exe" (
  echo [ERROR] cpolar.exe not found!
  pause
  exit /b 1
)

echo.
echo ============================================
echo   Novel Reader - Internet Access Mode
echo ============================================
echo.

echo [1/2] Starting Django...
start "DjangoServer" /min cmd /c ""%PYTHON%" manage.py runserver 0.0.0.0:18345 --noreload"

timeout /t 3 /nobreak >nul

echo [2/2] Starting Cpolar tunnel...
echo.
echo ============================================
echo   Wait for https://xxxx.cpolar.cn URL below
echo   Copy URL to phone browser to read novels!
echo   Close this window to stop
echo ============================================
echo.

"%~dp0cpolar.exe" http 18345

taskkill /f /fi "WINDOWTITLE eq DjangoServer*" >nul 2>&1
pause
