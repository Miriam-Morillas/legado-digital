"""Crea una copia de seguridad completa de esta instalación (datos, documentos cifrados y llavero).

Uso: python manage.py backup_create                 (en backend/var/copias/<fecha>)
     python manage.py backup_create --destino RUTA  (por ejemplo, un disco externo)
     python manage.py backup_create --sin-llavero   (el llavero se guarda aparte por tu cuenta)
"""

from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core import backup


class Command(BaseCommand):
    help = "Crea una copia de seguridad completa y verificable."

    def add_arguments(self, parser):
        parser.add_argument("--destino", default="")
        parser.add_argument("--sin-llavero", action="store_true")

    def handle(self, *args, destino="", sin_llavero=False, **options):
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        dest = Path(destino) if destino else Path(settings.BASE_DIR) / "var" / "copias" / f"legado-{settings.LEGADO_MODE}-{stamp}"
        try:
            manifest = backup.create(dest, include_keyring=not sin_llavero)
        except backup.BackupError as exc:
            raise CommandError(str(exc)) from None
        total = sum(manifest["counts"].values())
        docs = sum(1 for k in manifest["files"] if k.startswith("documentos/"))
        self.stdout.write(self.style.SUCCESS(f"Copia creada en: {dest}"))
        self.stdout.write(f"  {total} registros, {docs} documentos cifrados" + ("" if sin_llavero else " y el llavero."))
        if not sin_llavero:
            self.stdout.write("  Incluye el llavero: guarda esta carpeta en un lugar seguro, como una contraseña.")
        else:
            self.stdout.write("  Sin llavero: sin él no se podrán leer los documentos. Guárdalo aparte.")
