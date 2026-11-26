@echo off
rem Servidor de la VERSION REAL sin ventana: lo arranca la app al abrirse si no hay ningun servidor en marcha,
rem y lo para al cerrarse. La salida va a var\real\servidor.log (sin contenido del legado: solo peticiones y errores).
call "%~dp0entorno-real.cmd"
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
if not exist "%~dp0var\real" mkdir "%~dp0var\real"
.venv\Scripts\python manage.py ensure_database >> "%~dp0var\real\servidor.log" 2>&1 || exit /b 1
.venv\Scripts\python manage.py migrate --noinput -v 0 >> "%~dp0var\real\servidor.log" 2>&1 || exit /b 1
.venv\Scripts\python manage.py create_keys >> "%~dp0var\real\servidor.log" 2>&1 || exit /b 1
.venv\Scripts\python manage.py runserver 127.0.0.1:8000 --noreload >> "%~dp0var\real\servidor.log" 2>&1
