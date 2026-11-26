@echo off
rem Servidor de la VERSION REAL sin ventana: lo arranca la app al abrirse si no hay ningun servidor en marcha,
rem y lo para al cerrarse. Todo en un solo proceso de Python (serve_local). Salida en var\real\servidor.log.
call "%~dp0entorno-real.cmd"
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
if not exist "%~dp0var\real" mkdir "%~dp0var\real"
.venv\Scripts\python manage.py serve_local >> "%~dp0var\real\servidor.log" 2>&1
