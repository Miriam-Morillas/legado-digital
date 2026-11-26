"""Crea de cero una base de datos solo para pruebas (por defecto legado_e2e). Uso: python -I prepare_db.py NOMBRE

Se conecta a la base de datos de la demo («legado») solo para borrar y crear la de pruebas; no toca sus datos.
Usa las mismas variables POSTGRES_* que el backend. El rol necesita el permiso CREATEDB (backend/README.md).
"""

import os
import re
import sys

import psycopg

name = sys.argv[1] if len(sys.argv) > 1 else "legado_e2e"
if not re.fullmatch(r"[a-z0-9_]{3,40}", name) or name == os.environ.get("POSTGRES_DB", "legado"):
    sys.exit("Nombre de base de datos de pruebas no válido.")

conn = psycopg.connect(
    host=os.environ.get("POSTGRES_HOST", "localhost"),
    port=os.environ.get("POSTGRES_PORT", "5432"),
    user=os.environ.get("POSTGRES_USER", "legado"),
    password=os.environ.get("POSTGRES_PASSWORD", "legado"),
    dbname=os.environ.get("POSTGRES_DB", "legado"),
    autocommit=True,
)
conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
conn.execute(f'CREATE DATABASE "{name}"')
conn.close()
print(f"Base de datos de pruebas «{name}» creada.")
