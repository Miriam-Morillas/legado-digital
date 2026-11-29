"""M11, T05 y T06: paquetes por destinatario, mensaje cifrado, selección explícita y sin acceso antes de la entrega."""

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection

from packages.models import Package

pytestmark = pytest.mark.django_db

LIST = "/api/v1/packages/"
MESSAGE = "Luis: las fotos de la abuela están en el álbum «Familia». Un abrazo enorme."


def detail(pk):
    return f"{LIST}{pk}/"


@pytest.fixture(autouse=True)
def storage(tmp_path, settings):
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)
    return tmp_path


@pytest.fixture
def luis_user(make_user):
    return make_user("luis")


@pytest.fixture
def setup(make_user, client_for, luis_user):
    """Ana con una persona que puede recibir (Luis, aceptada), otra que no, un documento y un elemento."""
    ana = client_for(make_user("ana"))
    luis_person = ana.post("/api/v1/people/", {"name": "Luis", "email": luis_user.email, "can_receive": True}, format="json").json()
    ana.post(f"/api/v1/people/{luis_person['id']}/invite/")
    code = mail.outbox[-1].body.split("Código de invitación:")[1].split()[0]
    luis = client_for(luis_user)
    assert luis.post("/api/v1/invitations/accept/", {"code": code}, format="json").status_code == 200
    marta = ana.post("/api/v1/people/", {"name": "Marta", "email": "marta@prueba.test", "can_receive": False}, format="json").json()
    doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("fotos.txt", "lista de fotos".encode())}, format="multipart").json()
    item = ana.post("/api/v1/inventory/", {"name": "Álbum familiar", "category": "fotografias"}, format="json").json()
    return {"ana": ana, "luis": luis, "luis_person": luis_person, "marta": marta, "doc": doc, "item": item}


def create(s, **extra):
    body = {"title": "Para Luis", "recipient": s["luis_person"]["id"], "message": MESSAGE,
            "documents": [s["doc"]["id"]], "inventory_items": [s["item"]["id"]], **extra}
    return s["ana"].post(LIST, body, format="json")


class TestPackages:
    def test_create_shows_what_recipient_would_receive(self, setup):
        r = create(setup)
        assert r.status_code == 201, r.content
        body = r.json()
        assert body["recipient"]["name"] == "Luis" and body["recipient"]["status"] == "aceptada"
        assert body["message"] == MESSAGE and body["has_message"] is True
        assert [d["title"] for d in body["documents"]] == ["fotos"]
        assert [i["name"] for i in body["inventory_items"]] == ["Álbum familiar"]
        listed = setup["ana"].get(LIST).json()
        assert len(listed) == 1 and "message" not in listed[0]  # la lista no descifra mensajes
        assert setup["ana"].get(detail(body["id"])).json()["message"] == MESSAGE

    def test_message_is_encrypted_at_rest(self, setup):
        pk = create(setup).json()["id"]
        blob = bytes(Package.objects.get(pk=pk).message_blob)
        assert blob[:4] == b"LDE1" and b"abuela" not in blob
        with connection.cursor() as cur:
            cur.execute("SELECT * FROM packages_package")
            assert "abuela" not in repr(cur.fetchall())

    def test_update_selection_and_message(self, setup):
        pk = create(setup).json()["id"]
        old_blob = bytes(Package.objects.get(pk=pk).message_blob)
        r = setup["ana"].patch(detail(pk), {"message": "Nuevo mensaje", "documents": [], "title": "  Para Luis (v2) "}, format="json")
        assert r.status_code == 200
        assert r.json()["message"] == "Nuevo mensaje" and r.json()["documents"] == [] and r.json()["title"] == "Para Luis (v2)"
        assert len(r.json()["inventory_items"]) == 1  # lo no enviado no cambia
        # Un mensaje antiguo no se puede volver a colocar: la versión forma parte de los datos asociados.
        Package.objects.filter(pk=pk).update(message_blob=old_blob)
        assert setup["ana"].get(detail(pk)).status_code == 500

    def test_without_recipient_and_without_message(self, setup):
        r = setup["ana"].post(LIST, {"title": "Borrador"}, format="json")
        assert r.status_code == 201 and r.json()["recipient"] is None and r.json()["has_message"] is False

    def test_validation(self, setup):
        a = setup["ana"]
        assert a.post(LIST, {"title": " "}, format="json").status_code == 400
        r = a.post(LIST, {"title": "X", "recipient": setup["marta"]["id"]}, format="json")
        assert r.status_code == 400 and "Puede recibir paquetes" in r.json()["fields"]["recipient"][0]
        assert a.post(LIST, {"title": "X", "message": "x" * 10_001}, format="json").status_code == 400

    def test_cannot_use_other_peoples_things(self, setup, make_user, client_for):
        bruno = client_for(make_user("bruno"))
        other_doc = bruno.post("/api/v1/documents/", {"file": SimpleUploadedFile("b.txt", b"de bruno")}, format="multipart").json()
        other_item = bruno.post("/api/v1/inventory/", {"name": "De Bruno", "category": "otros"}, format="json").json()
        other_person = bruno.post("/api/v1/people/", {"name": "P", "email": "p@prueba.test", "can_receive": True}, format="json").json()
        a = setup["ana"]
        for field, value in (("documents", [other_doc["id"]]), ("inventory_items", [other_item["id"]]), ("recipient", other_person["id"])):
            r = a.post(LIST, {"title": "X", field: value}, format="json")
            assert r.status_code == 400 and field in r.json()["fields"]
        assert Package.objects.count() == 0

    def test_protects_referenced_document_item_and_receive_flag(self, setup):
        create(setup)
        a = setup["ana"]
        r = a.delete(f"/api/v1/documents/{setup['doc']['id']}/")
        assert r.status_code == 409 and "Para Luis" in r.json()["error"]
        r = a.delete(f"/api/v1/inventory/{setup['item']['id']}/")
        assert r.status_code == 409
        r = a.patch(f"/api/v1/people/{setup['luis_person']['id']}/", {"can_receive": False}, format="json")
        assert r.status_code == 400 and "can_receive" in r.json()["fields"]
        # Tras quitarlo del paquete, sí se puede borrar
        pk = Package.objects.get().pk
        a.patch(detail(pk), {"documents": []}, format="json")
        assert a.delete(f"/api/v1/documents/{setup['doc']['id']}/").status_code == 204

    def test_deleting_person_leaves_package_without_recipient(self, setup):
        pk = create(setup).json()["id"]
        setup["ana"].delete(f"/api/v1/people/{setup['luis_person']['id']}/")
        assert setup["ana"].get(detail(pk)).json()["recipient"] is None

    def test_delete_package(self, setup):
        pk = create(setup).json()["id"]
        assert setup["ana"].delete(detail(pk)).status_code == 204
        assert setup["ana"].delete(f"/api/v1/documents/{setup['doc']['id']}/").status_code == 204

    def test_missing_key_is_safe(self, setup, storage):
        pk = create(setup).json()["id"]
        (storage / "llavero" / "k1.key").unlink()
        r = setup["ana"].get(detail(pk))
        assert r.status_code == 503 and "abuela" not in r.content.decode()


class TestNoAccessBeforeDelivery:
    """T06 (destinatario): con el paquete preparado y la invitación aceptada, no ve nada."""

    def test_recipient_sees_nothing(self, setup):
        pk = create(setup).json()["id"]
        luis = setup["luis"]
        assert luis.get(LIST).json() == []
        assert luis.get(detail(pk)).status_code == 404
        assert luis.patch(detail(pk), {"title": "x"}, format="json").status_code == 404
        assert luis.delete(detail(pk)).status_code == 404
        assert luis.get(f"/api/v1/documents/{setup['doc']['id']}/download/").status_code == 404
        trusted = luis.get("/api/v1/invitations/trusted-by/").json()
        assert "abuela" not in repr(trusted) and "Para Luis" not in repr(trusted)
        events = luis.get("/api/v1/activity/events/").json()
        assert not any(e["action"].startswith("paquete.") for e in events)

    @pytest.mark.parametrize("role", ["revisor", "aseguradora"])
    def test_other_roles(self, setup, make_user, client_for, role):
        pk = create(setup).json()["id"]
        other = client_for(make_user(role, role=role))
        assert other.get(LIST).status_code == 403
        assert other.get(detail(pk)).status_code == 403

    def test_other_holder(self, setup, make_user, client_for):
        pk = create(setup).json()["id"]
        bruno = client_for(make_user("bruno"))
        assert bruno.get(LIST).json() == []
        for r in (bruno.get(detail(pk)), bruno.patch(detail(pk), {"title": "x"}, format="json"), bruno.delete(detail(pk))):
            assert r.status_code == 404
