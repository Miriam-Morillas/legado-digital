@echo off
rem Arranca el servidor de Legado Digital en la VERSION REAL (base de datos propia y vacia, sin datos ficticios).
rem Deja esta ventana abierta mientras uses la app. Para pararlo, cierra la ventana o pulsa Ctrl+C.
rem No se conecta a internet al arrancar: los avisos de INCIBE solo se leen al pulsar «Actualizar ahora» en la app.
rem La configuracion se carga ANTES de chcp: despues de chcp 65001, «call» no encuentra el archivo.
call "%~dp0backend\entorno-real.cmd"
cd /d "%~dp0backend"
chcp 65001 >nul
echo Preparando Legado Digital (version real)...
.venv\Scripts\python manage.py ensure_database || goto error
.venv\Scripts\python manage.py migrate --noinput -v 0 || goto error
.venv\Scripts\python manage.py create_keys || goto error
echo.
echo Servidor listo en http://127.0.0.1:8000  -  ya puedes abrir la app Legado Digital.
echo No cierres esta ventana mientras la uses. Haz copias con «Hacer copia de seguridad.cmd».
.venv\Scripts\python manage.py runserver 127.0.0.1:8000 --noreload
goto :eof
:error
echo.
echo No se ha podido arrancar. Comprueba que PostgreSQL esta en marcha y vuelve a intentarlo.
pause
