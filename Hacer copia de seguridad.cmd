@echo off
rem Copia de seguridad completa de la VERSION REAL: datos, documentos cifrados y llavero, con huella de cada archivo.
rem Se puede hacer con la app abierta. La copia queda en backend\var\copias\ ; muevela despues a un disco externo.
rem La configuracion se carga ANTES de chcp: despues de chcp 65001, «call» no encuentra el archivo.
call "%~dp0backend\entorno-real.cmd"
cd /d "%~dp0backend"
chcp 65001 >nul
.venv\Scripts\python manage.py backup_create
echo.
echo Si quieres comprobarla:  .venv\Scripts\python manage.py backup_restore "RUTA DE LA COPIA" --comprobar
pause
