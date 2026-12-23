@echo off
setlocal
title Biblioteca Comunitaria EscenaCR - SBCECR
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo No se encontro Node.js en este equipo.
  echo Instala Node.js 22 LTS ^(22.13 o posterior^) desde https://nodejs.org
  echo Cierra y vuelve a abrir esta ventana despues de instalarlo.
  echo.
  pause
  exit /b 1
)

echo Iniciando la Biblioteca Comunitaria EscenaCR...
echo Cuando veas "SBCECR escuchando", abre http://localhost:3000 en tu navegador.
echo Para detener el servidor presiona Ctrl+C en esta ventana.
echo.
node server.js
if errorlevel 1 (
  echo.
  echo El servidor se detuvo con un error. Revisa el mensaje de arriba y la BITACORA.
  pause
)
endlocal
