@echo off
title Facturador ARCA
cd /d "%~dp0"

rem Si ya esta corriendo, solo abre el navegador
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3737/api/config -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  start "" http://localhost:3737
  exit /b
)

echo.
echo   Facturador corriendo en http://localhost:3737
echo   Se apaga solo al cerrar la pagina (o cerrando esta ventana).
echo.
set ABRIR_NAVEGADOR=1
call npm run web
rem Si se apago por un error, deja la ventana abierta para poder leerlo
if errorlevel 1 pause
