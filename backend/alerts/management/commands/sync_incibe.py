"""Sincroniza los avisos públicos de INCIBE (E02).

Uso: python manage.py sync_incibe                     (una vez, desde internet)
     python manage.py sync_incibe --loop 21600        (cada 6 horas)
     python manage.py sync_incibe --from-file cert=ruta.xml  (sin conexión: pruebas o demo)
"""

import time
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from alerts import services
from alerts.models import Source


class Command(BaseCommand):
    help = "Lee los canales RSS oficiales de INCIBE y guarda los avisos nuevos."

    def add_arguments(self, parser):
        parser.add_argument("--loop", type=int, default=0, help="Repetir cada N segundos (mínimo 600).")
        parser.add_argument("--from-file", action="append", default=[], metavar="CANAL=RUTA")

    def handle(self, *args, loop=0, from_file=(), **options):
        files = {}
        for spec in from_file:
            source, _, path = spec.partition("=")
            if source not in Source.values or not path:
                raise CommandError(f"Usa --from-file ciudadania=ruta o cert=ruta, no «{spec}».")
            files[source] = Path(path).read_bytes()
        if loop and loop < 600:
            raise CommandError("Para no cargar a INCIBE, el intervalo mínimo es de 600 segundos.")
        while True:
            for source in Source.values:
                if files and source not in files:
                    continue
                state = services.sync_source(source, data=files.get(source))
                if state.last_error:
                    self.stderr.write(f"{source}: {state.last_error}")
                else:
                    self.stdout.write(f"{source}: {state.items_seen} avisos leídos.")
            if not loop:
                return
            time.sleep(loop)
