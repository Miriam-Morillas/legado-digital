"""M09 y T06: personas de confianza, invitación, aceptación y revocación sin acceso prematuro."""

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from core.models import AuditEvent
from people.models import Invitation, TrustedPerson, hash_code

pytestmark = pytest.mark.django_db

PEOPLE = "/api/v1/people/"
LOOKUP = "/api/v1/invitations/lookup/"
ACCEPT = "/api/v1/invitations/accept/"
DECLINE = "/api/v1/invitations/decline/"
TRUSTED_BY = "/api/v1/invitations/trusted-by/"


def detail(pk, action=""):
    return f"{PEOPLE}{pk}/{action + '/' if action else ''}"


def last_code():
    return mail.outbox[-1].body.split("Código de invitación:")[1].split()[0]


@pytest.fixture
def ana(make_user, client_for):
    return client_for(make_user("ana"))


@pytest.fixture
def luis_user(make_user):
    return make_user("luis")


@pytest.fixture
def luis(luis_user, client_for):
    return client_for(luis_user)


def add_luis(ana, **extra):
    r = ana.post(PEOPLE, {"name": "Luis", "email": "LUIS@prueba.test", "relationship": "Hijo", **extra}, format="json")
    assert r.status_code == 201, r.content
    return r.json()


class TestOwnerCrud:
    def test_create_list_update_delete(self, ana):
        person = add_luis(ana, can_receive=True)
        assert person["email"] == "luis@prueba.test"
        assert person["status"] == "sin_invitar"
        assert person["has_account"] is False
        assert [p["name"] for p in ana.get(PEOPLE).json()] == ["Luis"]
        r = ana.patch(detail(person["id"]), {"relationship": "Hijo mayor", "can_receive": False}, format="json")
        assert r.status_code == 200 and r.json()["relationship"] == "Hijo mayor"
        assert ana.delete(detail(person["id"])).status_code == 204
        assert ana.get(PEOPLE).json() == []

    def test_validation(self, ana):
        assert ana.post(PEOPLE, {"name": " ", "email": "x@prueba.test"}, format="json").status_code == 400
        assert ana.post(PEOPLE, {"name": "X", "email": "no-correo"}, format="json").status_code == 400
        r = ana.post(PEOPLE, {"name": "Yo", "email": "ANA@prueba.test"}, format="json")
        assert r.status_code == 400 and "email" in r.json()["fields"]
        add_luis(ana)
        r = ana.post(PEOPLE, {"name": "Otro Luis", "email": "luis@prueba.test"}, format="json")
        assert r.status_code == 400 and "email" in r.json()["fields"]

    def test_status_and_link_cannot_be_forced(self, ana, luis_user):
        r = ana.post(PEOPLE, {"name": "Luis", "email": "luis@prueba.test", "status": "aceptada", "linked_user": luis_user.pk}, format="json")
        person = TrustedPerson.objects.get(pk=r.json()["id"])
        assert person.status == "sin_invitar" and person.linked_user is None

    def test_other_holder_and_other_roles_cannot_touch_people(self, ana, make_user, client_for):
        pk = add_luis(ana)["id"]
        bruno = client_for(make_user("bruno"))
        assert bruno.get(PEOPLE).json() == []
        for call in (bruno.get(detail(pk)), bruno.patch(detail(pk), {"name": "x"}, format="json"), bruno.delete(detail(pk)),
                     bruno.post(detail(pk, "invite")), bruno.post(detail(pk, "revoke"))):
            assert call.status_code == 404
        aseguradora = client_for(make_user("aseguradora", role="aseguradora"))
        assert aseguradora.get(PEOPLE).status_code == 403
        assert aseguradora.post(PEOPLE, {"name": "X", "email": "x@prueba.test"}, format="json").status_code == 403
        assert TrustedPerson.objects.get(pk=pk).name == "Luis"


class TestInvitation:
    def test_inviter_gets_the_code_but_only_the_invited_email_can_use_it(self, ana, luis, make_user, client_for):
        """Versión sin correo: quien invita recibe el código para pasarlo por su cuenta. Solo sirve a una cuenta con el
        correo invitado; ni la titular ni otra persona pueden usarlo."""
        pk = add_luis(ana)["id"]
        code = ana.post(detail(pk, "invite")).json()["invitation_code"]
        assert code == last_code()
        assert ana.post("/api/v1/invitations/accept/", {"code": code}, format="json").status_code != 200
        intrusa = client_for(make_user("intrusa"))
        assert intrusa.post("/api/v1/invitations/accept/", {"code": code}, format="json").status_code != 200
        assert luis.post("/api/v1/invitations/accept/", {"code": code}, format="json").status_code == 200
        assert "invitation_code" not in ana.get(PEOPLE).json()[0]

    def test_invite_sends_code_to_dev_mailbox_and_stores_only_hash(self, ana):
        pk = add_luis(ana)["id"]
        r = ana.post(detail(pk, "invite"))
        assert r.status_code == 200 and r.json()["status"] == "invitada"
        assert mail.outbox[-1].to == ["luis@prueba.test"]
        code = last_code()
        invitation = Invitation.objects.get(person_id=pk)
        assert invitation.code_hash == hash_code(code)
        assert code.replace("-", "") not in invitation.code_hash
        assert "no te da acceso a su legado" in mail.outbox[-1].body
        assert code not in repr(list(AuditEvent.objects.values()))

    def test_accept_requires_code_and_same_email(self, ana, luis, make_user, client_for):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        code = last_code()
        # Otra cuenta con el código no puede aceptarla (escribir o reenviar no basta)
        marta = client_for(make_user("marta"))
        assert marta.post(LOOKUP, {"code": code}, format="json").status_code == 404
        assert marta.post(ACCEPT, {"code": code}, format="json").status_code == 404
        # Tampoco el propio titular
        assert ana.post(ACCEPT, {"code": code}, format="json").status_code == 404
        # Luis ve un resumen mínimo y acepta (el código se escribe sin guiones ni mayúsculas)
        preview = luis.post(LOOKUP, {"code": code.lower().replace("-", " ")}, format="json")
        assert preview.status_code == 200
        assert set(preview.json()) == {"owner_name", "relationship", "can_receive", "expires_at"}
        r = luis.post(ACCEPT, {"code": code}, format="json")
        assert r.status_code == 200 and r.json()["status"] == "aceptada"
        person = TrustedPerson.objects.get(pk=pk)
        assert person.status == "aceptada" and person.linked_user.email == "luis@prueba.test"
        assert ana.get(detail(pk)).json()["has_account"] is True

    def test_code_is_single_use_and_old_code_dies_on_resend(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        first = last_code()
        ana.post(detail(pk, "invite"))
        second = last_code()
        assert first != second
        assert luis.post(ACCEPT, {"code": first}, format="json").status_code == 404
        assert luis.post(ACCEPT, {"code": second}, format="json").status_code == 200
        assert luis.post(ACCEPT, {"code": second}, format="json").status_code == 404
        assert ana.post(detail(pk, "invite")).status_code == 409  # ya aceptada

    def test_expired_code(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        Invitation.objects.filter(person_id=pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        assert luis.post(ACCEPT, {"code": last_code()}, format="json").status_code == 404

    def test_decline(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        r = luis.post(DECLINE, {"code": last_code()}, format="json")
        assert r.status_code == 200 and r.json()["status"] == "rechazada"
        person = TrustedPerson.objects.get(pk=pk)
        assert person.status == "rechazada" and person.linked_user is None
        assert luis.get(TRUSTED_BY).json() == []

    def test_only_person_accounts_can_accept(self, ana, make_user, client_for):
        r = ana.post(PEOPLE, {"name": "Revisora", "email": "revisora@prueba.test"}, format="json")
        ana.post(detail(r.json()["id"], "invite"))
        revisora = client_for(make_user("revisora", role="revisor"))
        assert revisora.post(ACCEPT, {"code": last_code()}, format="json").status_code == 403

    def test_email_locked_while_invited_or_accepted(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        r = ana.patch(detail(pk), {"email": "otro@prueba.test"}, format="json")
        assert r.status_code == 400 and "email" in r.json()["fields"]

    def test_invitee_timeline_and_owner_timeline(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        luis.post(ACCEPT, {"code": last_code()}, format="json")
        owner_events = [e["action"] for e in ana.get("/api/v1/activity/events/").json()]
        luis_events = [e["action"] for e in luis.get("/api/v1/activity/events/").json()]
        assert "invitacion.aceptada" in owner_events and "invitacion.aceptada_por_mi" not in owner_events
        assert "invitacion.aceptada_por_mi" in luis_events and "persona.invitada" not in luis_events


class TestNoPrematureAccess:
    """T06: aceptar la invitación no da acceso a nada del legado del titular."""

    def test_accepted_person_cannot_read_owner_data(self, ana, luis):
        item = ana.post("/api/v1/inventory/", {"name": "Diario", "category": "documentos", "instructions": "privado"}, format="json").json()
        pk = add_luis(ana, can_receive=True)["id"]
        ana.post(detail(pk, "invite"))
        assert luis.post(ACCEPT, {"code": last_code()}, format="json").status_code == 200

        assert luis.get("/api/v1/inventory/").json() == []
        assert luis.get(f"/api/v1/inventory/{item['id']}/").status_code == 404
        assert luis.get(PEOPLE).json() == []
        assert luis.get(detail(pk)).status_code == 404
        trusted = luis.get(TRUSTED_BY).json()
        assert len(trusted) == 1
        assert set(trusted[0]) == {"id", "owner_name", "relationship", "can_receive", "accepted_at"}
        events = luis.get("/api/v1/activity/events/").json()
        assert not any(e["action"].startswith("inventario.") for e in events)
        assert "Diario" not in repr(trusted) + repr(events)

    def test_revoke_unlinks_and_kills_pending_code(self, ana, luis):
        pk = add_luis(ana)["id"]
        ana.post(detail(pk, "invite"))
        code = last_code()
        r = ana.post(detail(pk, "revoke"))
        assert r.status_code == 200 and r.json()["status"] == "revocada"
        assert luis.post(ACCEPT, {"code": code}, format="json").status_code == 404
        ana.post(detail(pk, "invite"))
        luis.post(ACCEPT, {"code": last_code()}, format="json")
        assert len(luis.get(TRUSTED_BY).json()) == 1
        ana.post(detail(pk, "revoke"))
        assert luis.get(TRUSTED_BY).json() == []
        assert TrustedPerson.objects.get(pk=pk).linked_user is None
        assert ana.post(detail(pk, "revoke")).status_code == 409

    def test_lookup_is_throttled(self, luis):
        codes = [luis.post(LOOKUP, {"code": f"AAAA-BBBB-{i:04d}"}, format="json").status_code for i in range(21)]
        assert codes[:20] == [404] * 20 and codes[20] == 429
