"""Prepara y arranca el servidor local en un solo proceso (más rápido que lanzar Python varias veces en Windows):
crea la base de datos si falta, aplica migraciones, crea el llavero si falta y arranca el servidor en 127.0.0.1.

Uso: python manage.py serve_local [--puerto 8000]
"""

from django.core.management import call_command
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Prepara (base de datos, migraciones, llavero) y arranca el servidor local en 127.0.0.1."

    def add_arguments(self, parser):
        parser.add_argument("--puerto", type=int, default=8000)

    def handle(self, *args, puerto=8000, **options):
        call_command("ensure_database", stdout=self.stdout)
        call_command("migrate", interactive=False, verbosity=0)
        call_command("create_keys", stdout=self.stdout)
        call_command("runserver", f"127.0.0.1:{puerto}", use_reloader=False)
