"""Restaura una copia de seguridad en una instalación VACÍA. Comprueba antes cada archivo y, después, descifra cada
documento; si algo falla, deshace lo hecho. Nunca sobrescribe datos existentes.

Uso: python manage.py backup_restore RUTA_DE_LA_COPIA
     python manage.py backup_restore RUTA --comprobar   (solo verifica la copia, sin restaurar)
"""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from core import backup


class Command(BaseCommand):
    help = "Restaura una copia de seguridad verificada en una instalación vacía."

    def add_arguments(self, parser):
        parser.add_argument("ruta")
        parser.add_argument("--comprobar", action="store_true", help="Solo comprueba la copia; no cambia nada.")

    def handle(self, *args, ruta, comprobar=False, **options):
        src = Path(ruta)
        try:
            if comprobar:
                m = backup.verify(src)
                self.stdout.write(self.style.SUCCESS(f"La copia está completa y sin cambios ({len(m['files'])} archivos, creada el {m['created_at']})."))
                return
            result = backup.restore(src)
        except backup.BackupError as exc:
            raise CommandError(str(exc)) from None
        self.stdout.write(self.style.SUCCESS(
            f"Copia restaurada y verificada: {sum(result['counts'].values())} registros y {result['documents']} documentos, todos legibles."
        ))
        self.stdout.write("Las sesiones no se copian: entra de nuevo en la app con tu correo y tu contraseña.")
