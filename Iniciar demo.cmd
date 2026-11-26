@echo off
rem Arranca el servidor en modo DEMO (cuentas ficticias de Ana, Luis, la revisora...). No uses datos reales aqui.
chcp 65001 >nul
cd /d "%~dp0backend"
set DJANGO_ENV=development
set LEGADO_MODE=demo
set DEMO_MODE=true
set POSTGRES_DB=legado
if "%POSTGRES_PORT%"=="" set POSTGRES_PORT=5433
echo Servidor de la DEMO en http://127.0.0.1:8000  (datos ficticios). No cierres esta ventana mientras la uses.
.venv\Scripts\python manage.py migrate --noinput -v 0 && .venv\Scripts\python manage.py runserver 127.0.0.1:8000 --noreload
pause
