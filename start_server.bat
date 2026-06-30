@echo off
chcp 65001 >nul 2>nul
title Novel Reader Web Server
color 0A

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

echo.
echo ============================================
echo   Novel Reader - Starting Django Server...
echo ============================================ 
echo.
echo   Python: %PYTHON%
echo   Local:  http://127.0.0.1:18345/
echo.
echo   Press Ctrl+C to stop
echo ============================================
echo.

"%PYTHON%" manage.py runserver 0.0.0.0:18345 --noreload

pause
