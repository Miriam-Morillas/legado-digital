"""Copia de seguridad completa de una instalación (datos, documentos cifrados y llavero) y su restauración verificada.

Principios: no se borra ni se sobrescribe nada del usuario. La restauración solo se hace en una instalación vacía,
comprueba la huella SHA-256 de cada archivo antes de empezar, descifra cada documento para verificarlo antes de
confirmar, y si algo falla deshace lo hecho (base de datos y archivos copiados). Las sesiones no se copian.
"""

import hashlib
import io
import json
import shutil
from datetime import datetime
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.core.management import call_command
from django.db import transaction

FORMAT = "legado-copia-1"
# Solo las apps de Legado Digital (lista explícita), sin tablas internas de Django. Las sesiones no se copian:
# tras restaurar, cada persona vuelve a iniciar sesión.
APPS = ["accounts", "core", "inventory", "people", "documents", "packages", "continuity", "contracts", "planning", "guidance", "alerts"]
README = """Copia de seguridad de Legado Digital
=====================================

Contiene tus datos (datos.json), tus documentos cifrados (documentos/) y, si no se indicó lo contrario, el llavero
con las claves que los descifran (llavero/). Con el llavero, quien tenga esta carpeta puede leer tus documentos:
guárdala como guardarías una contraseña (un disco externo que solo uses tú, por ejemplo).

Para restaurarla en una instalación vacía: «Restaurar copia de seguridad.cmd» o
    python manage.py backup_restore "RUTA DE ESTA CARPETA"
La restauración comprueba que ningún archivo esté dañado y no toca una instalación que ya tenga datos.
"""


class BackupError(Exception):
    """Mensaje apto para la persona usuaria. Si se lanza durante una restauración, no se ha cambiado nada."""


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


EXCLUDED = ["accounts.Session"]


def _models():
    return [m for m in apps.get_models() if m._meta.app_label in APPS and m._meta.label not in EXCLUDED]


def counts() -> dict:
    return {m._meta.label: m.objects.count() for m in _models() if m.objects.exists()}


def create(dest: Path, include_keyring: bool = True) -> dict:
    if dest.exists() and any(dest.iterdir()):
        raise BackupError(f"La carpeta de destino ya tiene archivos: {dest}. Elige otra para no mezclar copias.")
    dest.mkdir(parents=True, exist_ok=True)
    data = dest / "datos.json"
    with transaction.atomic():  # una sola transacción: los datos son coherentes entre sí
        # Se escribe en UTF-8 a mano: con output= Django usa la codificación del sistema (cp1252 en Windows) y
        # los textos con tildes no se podrían volver a leer.
        buffer = io.StringIO()
        call_command("dumpdata", *APPS, exclude=EXCLUDED, natural_foreign=True, stdout=buffer, verbosity=0)
        data.write_text(buffer.getvalue(), encoding="utf-8")
        snapshot = counts()
    files = {"datos.json": sha256(data)}
    docs_src = Path(settings.LEGADO_DOCUMENTS_DIR)
    if docs_src.is_dir():
        for f in sorted(p for p in docs_src.iterdir() if p.is_file() and not p.name.endswith(".tmp")):
            target = dest / "documentos" / f.name
            target.parent.mkdir(exist_ok=True)
            shutil.copy2(f, target)
            files[f"documentos/{f.name}"] = sha256(target)
    if include_keyring:
        key_src = Path(settings.LEGADO_KEYRING_DIR)
        if not (key_src / "current").is_file():
            raise BackupError("No se encuentra el llavero de esta instalación: sin él, los documentos de la copia no se podrían leer.")
        for f in sorted(p for p in key_src.iterdir() if p.is_file()):
            target = dest / "llavero" / f.name
            target.parent.mkdir(exist_ok=True)
            shutil.copy2(f, target)
            files[f"llavero/{f.name}"] = sha256(target)
    manifest = {
        "format": FORMAT,
        "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "mode": getattr(settings, "LEGADO_MODE", "demo"),
        "includes_keyring": include_keyring,
        "counts": snapshot,
        "files": files,
    }
    (dest / "manifiesto.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (dest / "LEEME.txt").write_text(README, encoding="utf-8")
    return manifest


def verify(src: Path) -> dict:
    """Comprueba la copia sin cambiar nada: formato, que estén todos los archivos y que ninguno haya cambiado."""
    try:
        manifest = json.loads((src / "manifiesto.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise BackupError("No es una copia de Legado Digital (falta o está dañado manifiesto.json).") from None
    if manifest.get("format") != FORMAT:
        raise BackupError("La copia tiene un formato que esta versión no reconoce.")
    for rel, expected in manifest["files"].items():
        path = src / rel
        if ".." in Path(rel).parts or not path.is_file():
            raise BackupError(f"Falta un archivo de la copia: {rel}. No se ha cambiado nada.")
        if sha256(path) != expected:
            raise BackupError(f"Un archivo de la copia está dañado o se ha modificado: {rel}. No se ha cambiado nada.")
    return manifest


def restore(src: Path) -> dict:
    from accounts.models import User
    from documents import crypto
    from documents.models import Document
    from documents.views import aad_for

    manifest = verify(src)
    if User.objects.exists():
        raise BackupError(
            "Esta instalación ya tiene cuentas. Para no perder nada, la copia solo se restaura en una instalación vacía."
        )
    docs_dir = Path(settings.LEGADO_DOCUMENTS_DIR)
    key_dir = Path(settings.LEGADO_KEYRING_DIR)
    backup_docs = sorted((src / "documentos").iterdir()) if (src / "documentos").is_dir() else []
    clashes = [f.name for f in backup_docs if (docs_dir / f.name).exists()]
    if clashes:
        raise BackupError("La carpeta de documentos de destino ya tiene archivos con los mismos nombres. No se ha cambiado nada.")

    created: list[Path] = []  # lo que copiamos nosotros, para deshacerlo si algo falla
    try:
        if manifest["includes_keyring"]:
            key_dir.mkdir(parents=True, exist_ok=True)
            for f in sorted((src / "llavero").iterdir()):
                target = key_dir / f.name
                if target.exists():
                    if sha256(target) != sha256(f):
                        raise BackupError(
                            f"El llavero de destino ya tiene una clave distinta con el nombre {f.name}. "
                            "No se ha cambiado nada; restaura en una instalación con el llavero vacío."
                        )
                    continue
                shutil.copy2(f, target)
                created.append(target)
        docs_dir.mkdir(parents=True, exist_ok=True)
        for f in backup_docs:
            shutil.copy2(f, docs_dir / f.name)
            created.append(docs_dir / f.name)
        with transaction.atomic():
            call_command("loaddata", str(src / "datos.json"), verbosity=0)
            # Verificación antes de confirmar: cada documento se descifra con el llavero de esta instalación.
            failed = []
            for doc in Document.objects.all():
                try:
                    crypto.decrypt(doc.path.read_bytes(), aad_for(doc))
                except Exception:  # noqa: BLE001 - cualquier fallo de lectura o descifrado invalida la restauración
                    failed.append(doc.pk)
            if failed:
                raise BackupError(
                    f"{len(failed)} documento(s) no se pueden descifrar con el llavero disponible. "
                    "No se ha restaurado nada. ¿Falta el llavero de la copia?"
                )
            restored = counts()
            if restored != manifest["counts"]:
                raise BackupError("Lo restaurado no coincide con lo que dice la copia. No se ha restaurado nada.")
    except BaseException:
        for path in reversed(created):
            path.unlink(missing_ok=True)
        raise
    return {"counts": restored, "documents": len(backup_docs), "keyring_restored": bool(manifest["includes_keyring"])}
