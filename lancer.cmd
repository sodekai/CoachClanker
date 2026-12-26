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
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js est introuvable. Installe la version LTS depuis https://nodejs.org puis relance.
  echo.
  pause
  exit /b 1
)
rem Version 20.6 ou plus : avant, node ne sait pas lire le fichier .env
set "NODE_OK="
for /f "tokens=1,2 delims=v." %%a in ('node -v') do (
  if %%a GTR 20 set "NODE_OK=1"
  if %%a EQU 20 if %%b GEQ 6 set "NODE_OK=1"
)
if not defined NODE_OK (
  echo.
  echo Ta version de Node.js est trop ancienne : il faut la 20.6 ou plus.
  echo Installe la version LTS depuis https://nodejs.org puis relance.
  echo.
  pause
  exit /b 1
)
rem La page est ouverte par server.js, une fois le serveur pret
set "OUVRIR_NAVIGATEUR=1"
node --env-file=.env server.js
pause
