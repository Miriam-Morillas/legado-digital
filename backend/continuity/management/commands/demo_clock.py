"""Reloj de demostración (SPEC T-04). Solo con DEMO_MODE=true; check --deploy falla si está activo.

Uso: python manage.py demo_clock                    (muestra la hora de la demo)
     python manage.py demo_clock --advance-days 8   (adelanta 8 días)
     python manage.py demo_clock --reset
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from continuity import clock


class Command(BaseCommand):
    help = "Muestra, adelanta o reinicia el reloj de demostración."

    def add_arguments(self, parser):
        parser.add_argument("--advance-days", type=float, default=0)
        parser.add_argument("--reset", action="store_true")

    def handle(self, *args, advance_days=0, reset=False, **options):
        if not settings.DEMO_MODE:
            raise CommandError("El reloj de demostración solo funciona con DEMO_MODE=true.")
        if reset:
            clock.reset()
        if advance_days:
            clock.advance(days=advance_days)
        self.stdout.write(f"Hora de la demo: {clock.now():%Y-%m-%d %H:%M} (desplazamiento {clock.offset()}).")
