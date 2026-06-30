@echo off
chcp 65001 >nul 2>nul
title Novel Reader - Desktop
color 0A

cd /d "%~dp0electron"

echo.
echo ==========
echo   Starting Novel Reader Desktop App
echo   Features: Transparency, Pin, Disguise
echo ==========
echo.

node start.js

pause
