"""D01, D02 y D03 (CHECKLIST, segunda etapa)."""

import re

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command

from continuity.models import ContinuityCase, Grant, Notice
from core.models import AuditEvent
from people.models import Invitation, TrustedPerson

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def demo(tmp_path, settings):
    settings.DEMO_MODE = True
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


def accept(ana, user, client_for, name, can_receive=True):
    person = ana.post("/api/v1/people/", {"name": name, "email": user.email, "can_receive": can_receive}, format="json").json()
    ana.post(f"/api/v1/people/{person['id']}/invite/")
    code = [m for m in mail.outbox if user.email in m.to][-1].body.split("Código de invitación:")[1].split()[0]
    client = client_for(user)
    client.post("/api/v1/invitations/accept/", {"code": code}, format="json")
    return person, client


@pytest.fixture
def plan(make_user, client_for):
    ana = client_for(make_user("ana"))
    luis_p, luis = accept(ana, make_user("luis"), client_for, "Luis")
    marta_p, marta = accept(ana, make_user("marta"), client_for, "Marta")
    doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("fotos.txt", "fotos <b>familia</b>".encode())}, format="multipart").json()
    album = ana.post("/api/v1/inventory/", {"name": "Álbum <script>alert(1)</script>", "category": "fotografias", "action": "conservar",
                                            "instructions": "Descargar todo.", "last_reviewed_on": "2026-11-01"}, format="json").json()
    sub = ana.post("/api/v1/inventory/", {"name": "Suscripción", "category": "suscripciones", "action": "solicitar_cierre",
                                          "instructions": "Darla de baja.", "last_reviewed_on": "2026-11-01"}, format="json").json()
    diary = ana.post("/api/v1/inventory/", {"name": "Diario", "category": "documentos"}, format="json").json()
    ana.post("/api/v1/packages/", {"title": "Para Luis", "recipient": luis_p["id"], "message": "Para ti.", "documents": [doc["id"]],
                                   "inventory_items": [album["id"]], "secret_label": "Router", "secret_note": "NOTA-XYZ"}, format="json")
    ana.post("/api/v1/packages/", {"title": "Para Marta", "recipient": marta_p["id"], "inventory_items": [sub["id"]]}, format="json")
    return dict(ana=ana, luis=luis, marta=marta, luis_p=luis_p, marta_p=marta_p, doc=doc, album=album, sub=sub, diary=diary)


def snapshot():
    return (Grant.objects.count(), Invitation.objects.count(), Notice.objects.count(), ContinuityCase.objects.count(),
            list(TrustedPerson.objects.order_by("id").values_list("status", "linked_user_id")), len(mail.outbox))


class TestD01Preview:
    def test_each_projection_only_its_selection_and_no_side_effects(self, plan):
        before = snapshot()
        luis = plan["ana"].get(f"/api/v1/people/{plan['luis_p']['id']}/preview/").json()
        marta = plan["ana"].get(f"/api/v1/people/{plan['marta_p']['id']}/preview/").json()
        assert [p["title"] for p in luis["packages"]] == ["Para Luis"]
        assert luis["packages"][0]["message"] == "Para ti." and luis["packages"][0]["secret_label"] == "Router"
        assert "NOTA-XYZ" not in repr(luis)
        assert [d["title"] for d in luis["packages"][0]["documents"]] == ["fotos"]
        assert [p["title"] for p in marta["packages"]] == ["Para Marta"]
        assert "Para Luis" not in repr(marta) and "fotos" not in repr(marta)
        assert luis["would_receive_now"] is True
        assert snapshot() == before  # ni concesiones, ni invitaciones, ni avisos, ni correos
        assert plan["luis"].get("/api/v1/received/").json() == []

    def test_not_accepted_explains_why(self, plan):
        pepa = plan["ana"].post("/api/v1/people/", {"name": "Pepa", "email": "pepa@prueba.test", "can_receive": True}, format="json").json()
        r = plan["ana"].get(f"/api/v1/people/{pepa['id']}/preview/").json()
        assert r["would_receive_now"] is False and "aceptado" in r["reason"]

    def test_foreign_ids_and_roles(self, plan, make_user, client_for):
        bruno = client_for(make_user("bruno"))
        assert bruno.get(f"/api/v1/people/{plan['luis_p']['id']}/preview/").status_code == 404
        assert plan["luis"].get(f"/api/v1/people/{plan['luis_p']['id']}/preview/").status_code == 404
        assert client_for(make_user("seg", role="aseguradora")).get(f"/api/v1/people/{plan['luis_p']['id']}/preview/").status_code == 403


class TestD02Readiness:
    def rules(self, client):
        return sorted((i["rule"], i["target"]["name"]) for i in client.get("/api/v1/readiness/").json()["issues"])

    def test_each_rule(self, plan):
        a = plan["ana"]
        # Diario: sin instrucciones y sin acción (un solo aviso por elemento, con los dos motivos)
        issues = a.get("/api/v1/readiness/").json()["issues"]
        diary = [i for i in issues if i["target"]["name"] == "Diario"]
        assert len(diary) == 1 and "instrucciones" in diary[0]["message"] and "acción" in diary[0]["message"] and diary[0]["action"]
        # Paquete sin destinatario
        a.post("/api/v1/packages/", {"title": "Borrador"}, format="json")
        assert ("paquete_sin_destinatario", "Borrador") in self.rules(a)
        # Destinatario sin aceptar
        pepa = a.post("/api/v1/people/", {"name": "Pepa", "email": "pepa@prueba.test", "can_receive": True}, format="json").json()
        a.post("/api/v1/packages/", {"title": "Para Pepa", "recipient": pepa["id"]}, format="json")
        assert ("destinatario_sin_aceptar", "Para Pepa") in self.rules(a)
        # Revisión antigua
        a.patch(f"/api/v1/inventory/{plan['sub']['id']}/", {"last_reviewed_on": "2025-01-01"}, format="json")
        assert ("revision_antigua", "Suscripción") in self.rules(a)
        assert ("revision_antigua", plan["album"]["name"]) not in self.rules(a)

    def test_resolving_updates_list_without_touching_delivery(self, plan):
        a = plan["ana"]
        before = snapshot()
        assert ("elemento_incompleto", "Diario") in self.rules(a)
        a.patch(f"/api/v1/inventory/{plan['diary']['id']}/", {"instructions": "No entregar.", "action": "mantener_sin_compartir", "last_reviewed_on": "2026-11-20"}, format="json")
        assert ("elemento_incompleto", "Diario") not in self.rules(a)
        assert snapshot() == before

    def test_missing_document_is_impossible(self, plan):
        """La regla «documento ya no disponible» no puede darse: la base de datos impide borrar uno seleccionado."""
        r = plan["ana"].delete(f"/api/v1/documents/{plan['doc']['id']}/")
        assert r.status_code == 409

    def test_only_owner(self, plan, make_user, client_for):
        assert plan["luis"].get("/api/v1/readiness/").json()["issues"] == []  # su propio plan, vacío
        assert client_for(make_user("rev", role="revisor")).get("/api/v1/readiness/").status_code == 403


class TestD03Guide:
    def test_owner_guide_is_self_contained_and_escaped(self, plan):
        r = plan["ana"].get("/api/v1/guide/")
        assert r.status_code == 200 and r["Content-Type"].startswith("text/html") and r["Content-Disposition"].startswith("attachment")
        page = r.content.decode()
        assert "<script" not in page.lower()
        assert "&lt;script&gt;alert(1)&lt;/script&gt;" in page
        assert not re.search(r"(src|href)=[\"']?(https?:|//)", page)  # nada remoto: se abre sin conexión
        assert "versión 1" in page and "Alcance de esta copia" in page and "Tareas pendientes" in page
        assert "Trámites externos" in page and "Instrucciones personales" in page
        assert "NOTA-XYZ" not in page

    def test_recipient_guide_only_after_delivery_and_only_their_package(self, plan):
        from continuity import clock, services

        luis, marta = plan["luis"], plan["marta"]
        plan["ana"].get("/api/v1/continuity/")
        assert luis.get("/api/v1/received/1/guide/").status_code == 404  # antes de la entrega
        for d in (31, 8, 8, 8):
            clock.advance(days=d)
            services.tick()
        from accounts.models import User
        rev = User.objects.create_user("rev@prueba.test", "una-clave-de-prueba-larga", display_name="Rev", role="revisor")
        case = ContinuityCase.objects.get()
        services.take(case.pk, rev)
        services.approve(case.pk, rev, "Evidencia ficticia de prueba.")
        clock.advance(days=3)
        services.tick()
        g_luis = Grant.objects.get(person__name="Luis")
        assert luis.get(f"/api/v1/received/{g_luis.pk}/guide/").status_code == 404  # sin abrir con el código
        code = [m for m in mail.outbox if "luis@prueba.test" in m.to and "Código de entrega:" in m.body][-1].body.split("Código de entrega:")[1].split()[0]
        luis.post(f"/api/v1/received/{g_luis.pk}/unlock/", {"code": code}, format="json")
        page = luis.get(f"/api/v1/received/{g_luis.pk}/guide/").content.decode()
        assert "Para ti." in page and "fotos" in page and "Descargar todo." in page
        assert "Para Marta" not in page and "Suscripción" not in page and "Diario" not in page and "NOTA-XYZ" not in page
        assert "<script" not in page.lower()
        assert marta.get(f"/api/v1/received/{g_luis.pk}/guide/").status_code == 404
        assert AuditEvent.objects.filter(action="guia.generada_destinatario").count() == 1
