"""Crea la base de datos de POSTGRES_DB si todavía no existe. Nunca borra nada.

Uso: POSTGRES_DB=legado_real python manage.py ensure_database
Se conecta a la base de datos de mantenimiento (POSTGRES_MAINTENANCE_DB, por defecto «legado») solo para crearla.
"""

import os
import re

import psycopg
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Crea la base de datos configurada si no existe (sin borrar nada)."

    def handle(self, *args, **options):
        db = settings.DATABASES["default"]
        name = db["NAME"]
        if not re.fullmatch(r"[a-z0-9_]{3,40}", name):
            raise CommandError("Nombre de base de datos no válido.")
        maintenance = os.environ.get("POSTGRES_MAINTENANCE_DB", "legado")
        try:
            conn = psycopg.connect(
                host=db["HOST"], port=db["PORT"], user=db["USER"], password=db["PASSWORD"], dbname=maintenance, autocommit=True
            )
        except psycopg.Error:
            raise CommandError("No se puede conectar con PostgreSQL. ¿Está en marcha?") from None
        with conn:
            exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (name,)).fetchone()
            if exists:
                self.stdout.write(f"La base de datos «{name}» ya existe: no se toca.")
                return
            conn.execute(f'CREATE DATABASE "{name}"')
        self.stdout.write(self.style.SUCCESS(f"Base de datos «{name}» creada (vacía)."))
