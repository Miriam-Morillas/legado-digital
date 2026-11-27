"""M17 y T11: la exportación contiene lo previsto y excluye secretos y datos ajenos."""

import io
import json
import zipfile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from knox.models import AuthToken

from accounts.models import User

pytestmark = pytest.mark.django_db

DOC = "Carta para Luis con acentos: «gracias»".encode()


@pytest.fixture(autouse=True)
def storage(tmp_path, settings):
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)
    return tmp_path


@pytest.fixture
def world(make_user, client_for):
    ana, bruno = client_for(make_user("ana")), client_for(make_user("bruno"))
    ana.post("/api/v1/inventory/", {"name": "Correo de Ana", "category": "correo", "instructions": "Cerrar en un año."}, format="json")
    doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("carta.txt", DOC)}, format="multipart").json()
    person = ana.post("/api/v1/people/", {"name": "Luis", "email": "luis@prueba.test", "can_receive": True}, format="json").json()
    ana.post("/api/v1/packages/", {"title": "Para Luis", "recipient": person["id"], "message": "Un abrazo.", "documents": [doc["id"]],
                                   "secret_label": "Router", "secret_note": "NOTA-SECRETA-XYZ"}, format="json")
    bruno.post("/api/v1/inventory/", {"name": "Banco de Bruno", "category": "finanzas"}, format="json")
    bruno.post("/api/v1/documents/", {"file": SimpleUploadedFile("bruno.txt", b"privado de Bruno")}, format="multipart")
    return dict(ana=ana, bruno=bruno, doc=doc)


def unzip(response):
    assert response.status_code == 200, response.content[:300]
    assert response["Content-Type"] == "application/zip"
    return zipfile.ZipFile(io.BytesIO(response.content))


def test_contents(world):
    z = unzip(world["ana"].get("/api/v1/export/"))
    names = z.namelist()
    assert "LEEME.txt" in names and "datos.json" in names
    assert "NO está cifrado" in z.read("LEEME.txt").decode()
    data = json.loads(z.read("datos.json"))
    assert data["cuenta"] == {"nombre": "Ana", "correo": "ana@prueba.test"}
    assert [i["name"] for i in data["inventario"]] == ["Correo de Ana"]
    assert data["personas_de_confianza"][0]["email"] == "luis@prueba.test"
    assert data["paquetes"][0]["message"] == "Un abrazo." and data["paquetes"][0]["recipient"] == "Luis"
    assert data["paquetes"][0]["one_time_note"] == {"label": "Router", "content": "(no exportable)"}
    doc_file = data["documentos"][0]["file"]
    assert z.read(doc_file) == DOC  # original idéntico


def test_excludes_secrets_and_other_accounts(world, storage):
    ana_user = User.objects.get(email="ana@prueba.test")
    raw = world["ana"].get("/api/v1/export/").content
    z = zipfile.ZipFile(io.BytesIO(raw))
    everything = b"".join(z.read(n) for n in z.namelist()).decode("utf-8", errors="replace")
    key = (storage / "llavero" / "k1.key").read_text().strip()
    for forbidden in ["Banco de Bruno", "privado de Bruno", "bruno@", "NOTA-SECRETA-XYZ", key, ana_user.password,
                      world["ana"].token, "argon2", "DJANGO_SECRET_KEY", ".ld", "LDE1", "digest"]:
        assert forbidden not in everything, forbidden
    assert not any(n.endswith((".env", ".key")) for n in z.namelist())
    assert AuthToken.objects.filter(user=ana_user).exists()  # exportar no toca la sesión


@pytest.mark.parametrize("role", ["revisor", "aseguradora"])
def test_other_roles_cannot_export(world, make_user, client_for, role):
    assert client_for(make_user(role, role=role)).get("/api/v1/export/").status_code == 403


def test_other_holder_only_gets_their_own(world):
    z = unzip(world["bruno"].get("/api/v1/export/"))
    data = json.loads(z.read("datos.json"))
    assert [i["name"] for i in data["inventario"]] == ["Banco de Bruno"]
    assert "Correo de Ana" not in z.read("datos.json").decode()
    assert all(DOC != z.read(n) for n in z.namelist())


def test_missing_key_gives_no_partial_zip(world, storage):
    (storage / "llavero" / "k1.key").unlink()
    r = world["ana"].get("/api/v1/export/")
    assert r.status_code == 503 and r["Content-Type"] == "application/json"


def test_unauthenticated():
    from rest_framework.test import APIClient

    assert APIClient().get("/api/v1/export/").status_code == 401


def test_history_is_complete(world):
    """La exportación es una copia de los datos propios: el historial no se recorta (antes se cortaba en 500)."""
    from core.models import AuditEvent, record

    ana = User.objects.get(email="ana@prueba.test")
    for _ in range(520):
        record("comprobacion.confirmada", actor=ana)
    expected = AuditEvent.objects.filter(owner=ana).count()
    data = json.loads(unzip(world["ana"].get("/api/v1/export/")).read("datos.json"))
    assert expected > 500
    assert len(data["historial"]) == expected
