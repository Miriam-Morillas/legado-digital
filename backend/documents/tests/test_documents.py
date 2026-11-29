"""M10, T03, T04, T05 (documentos) y T12: subida, cifrado, descarga, fallo seguro, rechazo y aislamiento."""

import hashlib
import os

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.test import override_settings

from core.models import AuditEvent
from documents import crypto
from documents.models import Document

pytestmark = pytest.mark.django_db

LIST = "/api/v1/documents/"

PDF = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n" + os.urandom(2048)
PNG = b"\x89PNG\r\n\x1a\n" + os.urandom(4096)
JPG = b"\xff\xd8\xff\xe0" + os.urandom(4096)
TXT = "Instrucciones para Luis: el álbum está en la carpeta «Familia». Contraseña nunca aquí.\n".encode()


def detail(pk, action=""):
    return f"{LIST}{pk}/{action + '/' if action else ''}"


@pytest.fixture(autouse=True)
def storage(tmp_path, settings):
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)
    return tmp_path


@pytest.fixture
def ana(make_user, client_for):
    return client_for(make_user("ana"))


@pytest.fixture
def bruno(make_user, client_for):
    return client_for(make_user("bruno"))


def upload(client, name, data, **extra):
    return client.post(LIST, {"file": SimpleUploadedFile(name, data), **extra}, format="multipart")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class TestEncryption:
    """T03: subida, cifrado y descarga; mismo hash; bytes guardados distintos del original."""

    @pytest.mark.parametrize("name, data, kind", [("contrato.pdf", PDF, "pdf"), ("foto.png", PNG, "png"),
                                                  ("foto.JPEG", JPG, "jpg"), ("notas.txt", TXT, "txt")])
    def test_roundtrip_is_identical_and_stored_bytes_are_not_plaintext(self, ana, name, data, kind):
        r = upload(ana, name, data, title="Mi documento", description="Para Luis")
        assert r.status_code == 201, r.content
        body = r.json()
        assert body["kind"] == kind and body["size"] == len(data) and body["original_name"] == name
        assert set(body) == {"id", "title", "description", "original_name", "kind", "kind_label", "size", "created_at", "updated_at"}
        doc = Document.objects.get(pk=body["id"])
        stored = doc.path.read_bytes()
        assert stored[:4] == b"LDE1"
        assert stored != data and data[:64] not in stored and data[-64:] not in stored
        assert len(stored) == len(data) + 4 + 2 + len(doc.key_id) + 16 + 12 + 16
        assert doc.storage_name.endswith(".ld") and "Mi documento" not in doc.storage_name

        d = ana.get(detail(doc.pk, "download"))
        assert d.status_code == 200
        assert sha(d.content) == sha(data)
        assert d["Content-Disposition"].startswith("attachment;")
        assert d["X-Content-Type-Options"] == "nosniff" and d["Cache-Control"] == "no-store"
        assert "sandbox" in d["Content-Security-Policy"]

    def test_same_file_twice_gives_different_ciphertexts(self, ana):
        a = Document.objects.get(pk=upload(ana, "a.txt", TXT).json()["id"]).path.read_bytes()
        b = Document.objects.get(pk=upload(ana, "b.txt", TXT).json()["id"]).path.read_bytes()
        assert a != b  # sal y nonce nuevos en cada cifrado

    def test_no_content_or_keys_in_database(self, ana, storage):
        upload(ana, "notas.txt", TXT)
        key = (storage / "llavero" / "k1.key").read_text().strip()
        with connection.cursor() as cur:
            cur.execute("SELECT * FROM documents_document")
            rows = repr(cur.fetchall())
        assert "álbum" not in rows and "Familia" not in rows and key not in rows
        assert not (storage / "documentos" / "k1.key").exists()

    def test_persists_and_reads_after_new_keyring_instance(self, ana):
        """Las claves no se regeneran: otra lectura del llavero (como tras reiniciar) descifra igual."""
        pk = upload(ana, "notas.txt", TXT).json()["id"]
        call_command("create_keys", verbosity=0)  # idempotente: no cambia la clave
        assert ana.get(detail(pk, "download")).content == TXT


class TestFailSafe:
    """T04: clave ausente o archivo manipulado → error claro, sin contenido parcial ni secretos."""

    def test_missing_key(self, ana, storage):
        pk = upload(ana, "notas.txt", TXT).json()["id"]
        (storage / "llavero" / "k1.key").unlink()
        r = ana.get(detail(pk, "download"))
        assert r.status_code == 503 and r.json()["code"] == "key_unavailable"
        assert b"lbum" not in r.content and b"Familia" not in r.content
        r = upload(ana, "otra.txt", TXT)
        assert r.status_code == 503
        assert Document.objects.count() == 1  # la subida fallida no deja registro ni archivo
        assert len(list((storage / "documentos").iterdir())) == 1

    def test_tampered_file(self, ana):
        pk = upload(ana, "contrato.pdf", PDF).json()["id"]
        path = Document.objects.get(pk=pk).path
        blob = bytearray(path.read_bytes())
        blob[-40] ^= 0x01
        path.write_bytes(bytes(blob))
        r = ana.get(detail(pk, "download"))
        assert r.status_code == 500 and r.json()["code"] == "integrity_error"
        assert PDF[:20] not in r.content

    def test_file_moved_to_another_document_is_rejected(self, ana):
        first = Document.objects.get(pk=upload(ana, "a.txt", TXT).json()["id"])
        second = Document.objects.get(pk=upload(ana, "b.txt", b"otro contenido").json()["id"])
        second.path.write_bytes(first.path.read_bytes())  # los datos asociados no coinciden
        assert ana.get(detail(second.pk, "download")).status_code == 500

    def test_missing_file(self, ana):
        pk = upload(ana, "a.txt", TXT).json()["id"]
        Document.objects.get(pk=pk).path.unlink()
        assert ana.get(detail(pk, "download")).status_code == 500

    def test_key_rotation_keeps_old_documents_readable(self, ana, storage):
        old = upload(ana, "a.txt", TXT).json()["id"]
        call_command("create_keys", "--rotate", verbosity=0)
        new = upload(ana, "b.txt", TXT).json()["id"]
        assert Document.objects.get(pk=old).key_id == "k1" and Document.objects.get(pk=new).key_id == "k2"
        assert ana.get(detail(old, "download")).content == TXT
        assert ana.get(detail(new, "download")).content == TXT

    def test_crypto_never_returns_partial_plaintext(self):
        aad = crypto.associated_data("document", 1, 1, 1)
        blob = crypto.encrypt(b"secreto completo", aad)
        with pytest.raises(crypto.IntegrityError):
            crypto.decrypt(blob[:-1], aad)
        with pytest.raises(crypto.IntegrityError):
            crypto.decrypt(blob, crypto.associated_data("document", 1, 2, 1))
        with pytest.raises(crypto.IntegrityError):
            crypto.decrypt(b"no es un archivo", aad)


class TestRejection:
    """T12: archivos no permitidos o demasiado grandes se rechazan en el servidor."""

    @pytest.mark.parametrize("name, data", [
        ("programa.exe", b"MZ\x90\x00" + b"\x00" * 100),
        ("programa.pdf", b"MZ\x90\x00" + b"\x00" * 100),       # ejecutable disfrazado
        ("pagina.html", b"<html><script>alert(1)</script></html>"),
        ("foto.png", PDF),                                      # contenido distinto de la extensión
        ("binario.txt", b"texto\x00con nulos"),
        ("latin.txt", "acentuación".encode("latin-1")),
        ("sin_extension", TXT),
        ("vacio.txt", b""),
    ])
    def test_rejected_types(self, ana, name, data):
        r = upload(ana, name, data)
        assert r.status_code == 400 and "file" in r.json()["fields"]
        assert Document.objects.count() == 0

    def test_too_large(self, ana, settings):
        settings.DOCUMENT_MAX_BYTES = 1024
        r = upload(ana, "grande.txt", b"a" * 2000)
        assert r.status_code == 400
        assert "tamaño máximo" in r.json()["fields"]["file"][0]
        assert Document.objects.count() == 0

    def test_path_in_filename_is_removed(self, ana, storage):
        r = upload(ana, "..\\..\\llavero\\k1.txt", TXT)
        assert r.status_code == 201
        doc = Document.objects.get(pk=r.json()["id"])
        assert doc.original_name == "k1.txt"
        assert doc.path.parent == storage / "documentos"

    def test_missing_file_field(self, ana):
        assert ana.post(LIST, {"title": "x"}, format="multipart").status_code == 400

    def test_default_title_from_filename(self, ana):
        assert upload(ana, "Testamento vital.pdf", PDF).json()["title"] == "Testamento vital"


class TestOwnership:
    """T05 (documentos): otro titular no lista, lee, descarga, modifica ni borra cambiando el id."""

    def test_isolation(self, ana, bruno):
        pk = upload(ana, "notas.txt", TXT, title="Privado de Ana").json()["id"]
        assert bruno.get(LIST).json() == []
        for r in (bruno.get(detail(pk)), bruno.get(detail(pk, "download")), bruno.patch(detail(pk), {"title": "Mío"}, format="json"),
                  bruno.delete(detail(pk))):
            assert r.status_code == 404
        assert ana.get(detail(pk)).json()["title"] == "Privado de Ana"

    @pytest.mark.parametrize("role", ["revisor", "aseguradora"])
    def test_other_roles(self, ana, make_user, client_for, role):
        pk = upload(ana, "notas.txt", TXT).json()["id"]
        other = client_for(make_user(role, role=role))
        assert other.get(LIST).status_code == 403
        assert other.get(detail(pk, "download")).status_code == 403
        assert upload(other, "x.txt", TXT).status_code == 403

    def test_unauthenticated(self, ana):
        from rest_framework.test import APIClient

        pk = upload(ana, "notas.txt", TXT).json()["id"]
        assert APIClient().get(detail(pk, "download")).status_code == 401

    def test_edit_metadata_and_delete_removes_file(self, ana):
        pk = upload(ana, "notas.txt", TXT).json()["id"]
        path = Document.objects.get(pk=pk).path
        r = ana.patch(detail(pk), {"title": "  Notas para Luis ", "description": "Revisadas", "kind": "pdf", "size": 1}, format="json")
        assert r.status_code == 200 and r.json()["title"] == "Notas para Luis" and r.json()["kind"] == "txt"
        assert ana.patch(detail(pk), {"title": " "}, format="json").status_code == 400
        assert ana.delete(detail(pk)).status_code == 204
        assert not path.exists()
        assert ana.get(detail(pk, "download")).status_code == 404
        actions = set(AuditEvent.objects.filter(target_type="document").values_list("action", flat=True))
        assert actions == {"documento.subido", "documento.modificado", "documento.eliminado"}
        assert "notas" not in repr(list(AuditEvent.objects.values()))


def test_keyring_cannot_live_inside_documents_dir(tmp_path):
    import importlib

    from django.core.exceptions import ImproperlyConfigured

    with override_settings():
        os.environ["LEGADO_DOCUMENTS_DIR"] = str(tmp_path / "docs")
        os.environ["LEGADO_KEYRING_DIR"] = str(tmp_path / "docs" / "llavero")
        try:
            import config.settings as s

            with pytest.raises(ImproperlyConfigured):
                importlib.reload(s)
        finally:
            del os.environ["LEGADO_DOCUMENTS_DIR"], os.environ["LEGADO_KEYRING_DIR"]
            importlib.reload(s)
