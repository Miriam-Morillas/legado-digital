"""Copia de seguridad y restauración (datos ficticios). Se restaura en una «instalación nueva»: base de datos vacía y
carpetas de documentos y llavero distintas. Nunca se sobrescribe nada y cualquier fallo deja todo como estaba."""

import hashlib
import io
import json

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command

from accounts.models import User
from core import backup
from documents.models import Document

pytestmark = pytest.mark.django_db(transaction=True)
CONTENT = "Testamento ficticio de prueba: el álbum es para Luis.".encode()


@pytest.fixture
def install(tmp_path, settings):
    """Instalación de origen con sus propias carpetas y su llavero."""
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "origen" / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "origen" / "llavero")
    call_command("create_keys", verbosity=0)
    return tmp_path


def populate(client_for, make_user):
    ana = client_for(make_user("ana"))
    ana.post("/api/v1/inventory/", {"name": "Álbum de fotos de la abuela Begoña", "category": "fotografias", "instructions": "Descargar «Viajes» y compartirlo: ¡gracias!"}, format="json")
    doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("carta.txt", CONTENT)}, format="multipart").json()
    luis = ana.post("/api/v1/people/", {"name": "Luis", "email": "luis@prueba.test", "can_receive": True}, format="json").json()
    ana.post("/api/v1/packages/", {"title": "Para Luis", "recipient": luis["id"], "message": "Mensaje cifrado ficticio", "documents": [doc["id"]]}, format="json")
    return doc


def new_installation(tmp_path, settings, name="destino"):
    """Base de datos vacía y carpetas nuevas, como un equipo recién instalado."""
    call_command("flush", interactive=False, verbosity=0)
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / name / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / name / "llavero")


def test_full_backup_and_restore_keeps_everything_readable(install, settings, client_for, make_user):
    doc = populate(client_for, make_user)
    before = backup.counts()
    dest = install / "copia"
    call_command("backup_create", "--destino", str(dest), stdout=io.StringIO())
    manifest = json.loads((dest / "manifiesto.json").read_text(encoding="utf-8"))
    assert manifest["includes_keyring"] and (dest / "llavero" / "current").is_file()
    assert not any("session" in k.lower() for k in manifest["counts"])  # las sesiones no se copian
    # Los documentos de la copia siguen cifrados
    assert all(CONTENT not in (dest / k).read_bytes() for k in manifest["files"] if k.startswith("documentos/"))

    new_installation(install, settings)
    assert not User.objects.exists()
    out = io.StringIO()
    call_command("backup_restore", str(dest), stdout=out)
    assert "todos legibles" in out.getvalue()
    assert backup.counts() == before
    # La cuenta funciona con su contraseña y el documento se descarga idéntico
    client = client_for(User.objects.get(email="ana@prueba.test"))
    data = client.get(f"/api/v1/documents/{doc['id']}/download/").content
    assert hashlib.sha256(data).digest() == hashlib.sha256(CONTENT).digest()
    assert client.get("/api/v1/packages/").json()[0]["title"] == "Para Luis"


def test_restore_refuses_an_installation_with_data(install, client_for, make_user):
    populate(client_for, make_user)
    dest = install / "copia"
    backup.create(dest)
    with pytest.raises(CommandError, match="ya tiene cuentas"):
        call_command("backup_restore", str(dest))
    assert User.objects.count() == 1  # no se ha tocado nada


def test_damaged_or_missing_file_is_detected_before_changing_anything(install, settings, client_for, make_user):
    populate(client_for, make_user)
    dest = install / "copia"
    backup.create(dest)
    victim = next((dest / "documentos").iterdir())
    victim.write_bytes(victim.read_bytes()[:-1] + b"X")
    with pytest.raises(CommandError, match="dañado"):
        call_command("backup_restore", str(dest), "--comprobar")
    new_installation(install, settings)
    with pytest.raises(CommandError, match="dañado"):
        call_command("backup_restore", str(dest))
    assert not User.objects.exists()
    victim.unlink()
    with pytest.raises(CommandError, match="Falta un archivo"):
        call_command("backup_restore", str(dest))


def test_without_the_right_keyring_nothing_is_restored(install, settings, client_for, make_user):
    populate(client_for, make_user)
    dest = install / "copia-sin-llavero"
    backup.create(dest, include_keyring=False)
    assert not (dest / "llavero").exists()
    new_installation(install, settings)
    call_command("create_keys", verbosity=0)  # la instalación nueva tiene OTRO llavero
    with pytest.raises(CommandError, match="no se pueden descifrar"):
        call_command("backup_restore", str(dest))
    assert not User.objects.exists() and not Document.objects.exists()
    # Tampoco quedan archivos copiados a medias
    from pathlib import Path

    assert not any(Path(settings.LEGADO_DOCUMENTS_DIR).iterdir())


def test_backup_never_mixes_with_an_existing_folder(install, client_for, make_user):
    populate(client_for, make_user)
    dest = install / "ocupada"
    dest.mkdir()
    (dest / "algo.txt").write_text("no tocar")
    with pytest.raises(CommandError, match="ya tiene archivos"):
        call_command("backup_create", "--destino", str(dest))
    assert (dest / "algo.txt").read_text() == "no tocar"
