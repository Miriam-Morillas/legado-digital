@echo off
rem Restaura una copia en la VERSION REAL. Solo funciona si esa instalacion esta VACIA: nunca sobrescribe datos.
rem Antes comprueba cada archivo y, despues, descifra cada documento; si algo falla, no cambia nada.
rem La configuracion se carga ANTES de chcp: despues de chcp 65001, «call» no encuentra el archivo.
call "%~dp0backend\entorno-real.cmd"
cd /d "%~dp0backend"
chcp 65001 >nul
echo Cierra antes la app y la ventana del servidor.
set /p COPIA=Arrastra aqui la carpeta de la copia (o escribe su ruta) y pulsa Intro: 
.venv\Scripts\python manage.py ensure_database
.venv\Scripts\python manage.py migrate --noinput -v 0
.venv\Scripts\python manage.py backup_restore %COPIA%
pause
