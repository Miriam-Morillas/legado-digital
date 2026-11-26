@echo off
rem Configuracion de la VERSION REAL (la usan los demas .cmd). Base de datos y archivos separados de la demo.
set DJANGO_ENV=development
set LEGADO_MODE=real
set DEMO_MODE=false
set POSTGRES_DB=legado_real
if "%POSTGRES_PORT%"=="" set POSTGRES_PORT=5433
set LEGADO_DOCUMENTS_DIR=%~dp0var\real\documentos
set LEGADO_KEYRING_DIR=%~dp0var\real\llavero
set EMAIL_FILE_PATH=%~dp0var\real\correo
