"""Crea el llavero de cifrado (explícito e idempotente). Uso: python manage.py create_keys [--rotate]

No regenera claves al arrancar: si ya hay una clave activa, no la toca. --rotate crea una nueva para las próximas
escrituras; las anteriores siguen sirviendo para leer. Nunca muestra el material de las claves.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from documents.crypto import Keyring, KeyringError


class Command(BaseCommand):
    help = "Crea (una vez) la clave maestra de cifrado en el llavero, o la rota con --rotate."

    def add_arguments(self, parser):
        parser.add_argument("--rotate", action="store_true")

    def handle(self, *args, rotate=False, **options):
        keyring = Keyring.from_settings()
        try:
            key_id, created = keyring.create(rotate=rotate)
        except (OSError, KeyringError) as exc:
            raise CommandError(f"No se ha podido preparar el llavero: {exc}") from exc
        state = "creada" if created else "ya existía (no se ha cambiado)"
        self.stdout.write(self.style.SUCCESS(f"Clave activa «{key_id}» {state}."))
        self.stdout.write(f"Llavero: {keyring.path}")
        self.stdout.write(
            "Guarda una copia de seguridad del llavero APARTE de la base de datos y de los archivos. "
            "Si se pierde, los documentos cifrados no se pueden recuperar."
        )
        if settings.IS_PRODUCTION and str(keyring.path).startswith(str(settings.BASE_DIR)):
            self.stdout.write(self.style.WARNING("En producción el llavero debería estar fuera de la carpeta del proyecto."))
