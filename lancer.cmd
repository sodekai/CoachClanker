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
set "FENETRE=node_modules\electron\dist\electron.exe"
if exist "%FENETRE%" goto ouvrir

rem Premiere utilisation : la fenetre de l'application (Electron) n'est pas encore installee
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js est introuvable. Installe la version LTS depuis https://nodejs.org puis relance.
  echo.
  pause
  exit /b 1
)
rem Version 22.12 ou plus : demandee par l'installation d'Electron
set "NODE_OK="
for /f "tokens=1,2 delims=v." %%a in ('node -v') do (
  if %%a GTR 22 set "NODE_OK=1"
  if %%a EQU 22 if %%b GEQ 12 set "NODE_OK=1"
)
if not defined NODE_OK (
  echo.
  echo Ta version de Node.js est trop ancienne : il faut la 22.12 ou plus.
  echo Installe la version LTS depuis https://nodejs.org puis relance.
  echo.
  pause
  exit /b 1
)
echo.
echo Premiere utilisation : installation de la fenetre de l'application, environ 160 Mo a telecharger.
echo.
call npm run installer
if not exist "%FENETRE%" (
  echo.
  echo L'installation n'a pas abouti. Verifie ta connexion internet puis relance.
  echo.
  pause
  exit /b 1
)

:ouvrir
rem Heritee de certains outils, cette variable empecherait la fenetre de s'ouvrir
set "ELECTRON_RUN_AS_NODE="
start "" "%FENETRE%" .
