"""Planificador de comprobaciones (SPEC T-03). Funciona con la app cerrada; repetirlo no duplica nada.

Uso: python manage.py run_scheduler            (una pasada)
     python manage.py run_scheduler --loop 60  (cada 60 s, hasta Ctrl+C)
"""

import time

from django.core.management.base import BaseCommand
from django.db import DatabaseError, connections

from continuity import clock, services


class Command(BaseCommand):
    help = "Ejecuta el planificador de comprobaciones, avisos y entregas aprobadas."

    def add_arguments(self, parser):
        parser.add_argument("--loop", type=int, default=0, help="Repetir cada N segundos.")

    def handle(self, *args, loop=0, **options):
        while True:
            try:
                done = services.tick()
            except DatabaseError as exc:
                # En bucle, una caída de la base de datos (reinicio de PostgreSQL) no detiene el planificador:
                # cada pasada es idempotente, así que basta con reintentar en la siguiente.
                if not loop:
                    raise
                connections.close_all()
                self.stderr.write(f"Base de datos no disponible ({type(exc).__name__}); se reintenta en {loop} s.")
                time.sleep(loop)
                continue
            self.stdout.write(
                f"{clock.now():%Y-%m-%d %H:%M} · casos abiertos {done['abiertos']}, avisos {done['avisos']}, "
                f"a revisión {done['a_revision']}, entregas {done['entregados']}"
            )
            if not loop:
                return
            time.sleep(loop)
