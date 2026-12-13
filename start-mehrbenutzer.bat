@echo off
chcp 65001 >nul
title Ausschreibung (Mehrbenutzer)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js ist nicht installiert.
  echo Bitte die LTS-Version von https://nodejs.org installieren und danach diese Datei erneut doppelklicken.
  start "" https://nodejs.org/de/download
  pause
  exit /b 1
)
node scripts\start.mjs --mehrbenutzer
pause
