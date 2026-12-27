@echo off
rem Lance l'application Fameck sur cet ordinateur et l'ouvre dans le navigateur.
rem Rien ne sort de la machine : internet ne sert qu'aux recherches facultatives (meteo, horaires a jour).
cd /d "%~dp0"
title Fameck - application locale
where python >nul 2>nul
if errorlevel 1 (
  echo Python est introuvable. Installez Python 3 depuis https://www.python.org/downloads/ puis relancez ce fichier.
  pause
  exit /b 1
)
python build\serveur.py 8163 --ouvrir
if errorlevel 1 pause
