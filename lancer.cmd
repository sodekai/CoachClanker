@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Coach Marathon
if not exist ".env" (
  echo.
  echo Le fichier .env est absent.
  echo Copie .env.example en .env puis colle ta cle API Intervals.icu dedans.
  echo.
  pause
  exit /b 1
)
start "" http://127.0.0.1:8787
node --env-file=.env server.js
pause
