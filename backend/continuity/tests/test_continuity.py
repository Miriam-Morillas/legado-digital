"""M12-M14 y T07, T08, T09: comprobaciones, avisos, revisión, entrega fijada y código de entrega."""

import hashlib

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.test import override_settings

from continuity import clock, services
from continuity.models import ContinuityCase, Grant, Notice
from people.models import TrustedPerson

pytestmark = pytest.mark.django_db

DOC_A = "Fotos de la familia para Luis".encode()


@pytest.fixture(autouse=True)
def demo(tmp_path, settings):
    settings.DEMO_MODE = True
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


def code_from_mail(marker, to):
    msg = [m for m in mail.outbox if to in m.to and marker in m.body][-1]
    return msg.body.split(marker)[1].split()[0]


def accept(ana, user, client_for, name):
    person = ana.post("/api/v1/people/", {"name": name, "email": user.email, "can_receive": True}, format="json").json()
    ana.post(f"/api/v1/people/{person['id']}/invite/")
    client = client_for(user)
    assert client.post("/api/v1/invitations/accept/", {"code": code_from_mail("Código de invitación:", user.email)}, format="json").status_code == 200
    return person, client


@pytest.fixture
def world(make_user, client_for):
    """Ana con dos destinatarios aceptados (Luis y Marta), un paquete para cada uno, y una revisora."""
    ana_user = make_user("ana")
    ana = client_for(ana_user)
    luis_p, luis = accept(ana, make_user("luis"), client_for, "Luis")
    marta_p, marta = accept(ana, make_user("marta"), client_for, "Marta")
    doc_a = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("fotos.txt", DOC_A)}, format="multipart").json()
    diary = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("diario.txt", "privado".encode())}, format="multipart").json()
    item = ana.post("/api/v1/inventory/", {"name": "Suscripción de vídeo", "category": "suscripciones", "instructions": "Darla de baja."}, format="json").json()
    pkg_a = ana.post("/api/v1/packages/", {"title": "Para Luis", "recipient": luis_p["id"], "message": "Para ti, Luis.", "documents": [doc_a["id"]]}, format="json").json()
    pkg_b = ana.post("/api/v1/packages/", {"title": "Para Marta", "recipient": marta_p["id"], "message": "Gracias, Marta.", "inventory_items": [item["id"]]}, format="json").json()
    revisora = client_for(make_user("revisora", role="revisor"))
    ana.get("/api/v1/continuity/")  # crea el plan con la hora de la demo
    return dict(ana=ana, ana_user=ana_user, luis=luis, marta=marta, luis_p=luis_p, marta_p=marta_p, doc_a=doc_a,
                diary=diary, item=item, pkg_a=pkg_a, pkg_b=pkg_b, revisora=revisora)


def advance(days):
    clock.advance(days=days)
    return services.tick()


def to_review():
    """30 días sin confirmar + margen + 2 avisos → revisión pendiente."""
    advance(31)
    advance(8)
    advance(8)
    advance(8)


def case_of(world):
    return ContinuityCase.objects.get(owner=world["ana_user"])


def approve(world, evidence="Certificado ficticio n.º 123 revisado (simulación)."):
    case = case_of(world)
    r = world["revisora"]
    assert r.post(f"/api/v1/review/cases/{case.pk}/take/").status_code == 200
    resp = r.post(f"/api/v1/review/cases/{case.pk}/approve/", {"evidence": evidence}, format="json")
    assert resp.status_code == 200, resp.content
    return case


class TestCheckinsAndNotices:
    """M12, M13 y T07."""

    def test_timeline_reaches_review_and_never_delivers(self, world):
        advance(31)
        case = case_of(world)
        assert case.state == "confirmacion_pendiente"
        assert Notice.objects.filter(case=case, kind="recordatorio").count() == 1
        advance(8)
        assert case_of(world).state == "avisos"
        advance(8)
        advance(8)
        assert case_of(world).state == "revision_pendiente"
        assert Notice.objects.filter(case=case, kind="aviso").count() == 2
        # Aunque pase mucho tiempo, la inactividad no aprueba ni entrega.
        for _ in range(5):
            advance(100)
        assert case_of(world).state == "revision_pendiente"
        assert Grant.objects.count() == 0
        assert world["luis"].get("/api/v1/received/").json() == []

    def test_scheduler_twice_does_not_duplicate(self, world):
        clock.advance(days=31)
        services.tick()
        services.tick()
        services.tick()
        assert ContinuityCase.objects.count() == 1
        assert Notice.objects.count() == 1
        clock.advance(days=8)
        services.tick()
        services.tick()
        assert Notice.objects.filter(kind="aviso").count() == 1
        mails = [m for m in mail.outbox if "comprobación" in m.subject or "Aviso" in m.subject]
        assert len(mails) == 2

    def test_confirm_activity_cancels_and_restarts(self, world):
        advance(31)
        advance(8)
        r = world["ana"].post("/api/v1/continuity/confirm/")
        assert r.status_code == 200 and r.json()["open_case"] is None and r.json()["cancelled_case"]
        assert case_of(world).state == "cancelado"
        advance(10)
        assert ContinuityCase.objects.count() == 1  # el plazo se reinició: no hay caso nuevo

    def test_owner_view_and_interval(self, world):
        body = world["ana"].get("/api/v1/continuity/").json()
        assert body["interval_days"] == 30 and body["open_case"] is None
        r = world["ana"].patch("/api/v1/continuity/", {"interval_days": 7}, format="json")
        assert r.status_code == 200 and r.json()["interval_days"] == 7
        assert world["ana"].patch("/api/v1/continuity/", {"interval_days": 0}, format="json").status_code == 400
        advance(8)
        assert case_of(world).state == "confirmacion_pendiente"

    @pytest.mark.parametrize("role", ["revisor", "aseguradora"])
    def test_only_holders_have_a_plan(self, make_user, client_for, role):
        assert client_for(make_user(role, role=role)).get("/api/v1/continuity/").status_code == 403


class TestReview:
    """T08: solo la revisora autorizada aprueba; confirmar actividad cancela el caso."""

    def test_roles_that_cannot_review(self, world, make_user, client_for):
        to_review()
        pk = case_of(world).pk
        for client in (world["ana"], world["luis"], client_for(make_user("aseguradora", role="aseguradora"))):
            assert client.get("/api/v1/review/cases/").status_code == 403
            assert client.post(f"/api/v1/review/cases/{pk}/take/").status_code == 403
            assert client.post(f"/api/v1/review/cases/{pk}/approve/", {"evidence": "x" * 20}, format="json").status_code == 403
        assert case_of(world).state == "revision_pendiente"

    def test_reviewer_sees_minimal_data(self, world):
        to_review()
        cases = world["revisora"].get("/api/v1/review/cases/").json()
        assert len(cases) == 1
        assert set(cases[0]) == {"id", "owner_name", "state", "state_label", "opened_at", "notices_sent", "last_confirmed_at", "mine", "evidence"}
        text = repr(cases)
        assert "Para Luis" not in text and "Fotos" not in text and "luis" not in text.lower()
        assert world["revisora"].get("/api/v1/inventory/").status_code == 403
        assert world["revisora"].get("/api/v1/packages/").status_code == 403
        assert world["revisora"].get(f"/api/v1/documents/{world['doc_a']['id']}/download/").status_code == 403

    def test_approve_requires_take_by_same_reviewer_and_evidence(self, world, make_user, client_for):
        to_review()
        pk = case_of(world).pk
        r = world["revisora"]
        assert r.post(f"/api/v1/review/cases/{pk}/approve/", {"evidence": "x" * 20}, format="json").status_code == 409
        assert r.post(f"/api/v1/review/cases/{pk}/take/").status_code == 200
        other = client_for(make_user("otra", role="revisor"))
        assert other.post(f"/api/v1/review/cases/{pk}/approve/", {"evidence": "x" * 20}, format="json").status_code == 409
        assert other.get("/api/v1/review/cases/").json() == []  # ya es de otra revisora
        assert r.post(f"/api/v1/review/cases/{pk}/approve/", {"evidence": "corta"}, format="json").status_code == 409
        resp = r.post(f"/api/v1/review/cases/{pk}/approve/", {"evidence": "Documento ficticio revisado."}, format="json")
        assert resp.status_code == 200 and resp.json()["state"] == "aprobacion_prueba"
        assert case_of(world).evidence.startswith("[SIMULACIÓN")

    def test_reviewer_linked_to_owner_cannot_review(self, world, make_user, client_for):
        to_review()
        linked = make_user("revisora2", role="revisor")
        TrustedPerson.objects.create(owner=world["ana_user"], name="R", email=linked.email, status="aceptada", linked_user=linked)
        client = client_for(linked)
        assert client.get("/api/v1/review/cases/").json() == []
        assert client.post(f"/api/v1/review/cases/{case_of(world).pk}/take/").status_code == 409

    def test_confirm_after_approval_cancels_and_blocks_delivery(self, world):
        to_review()
        approve(world)
        world["ana"].post("/api/v1/continuity/confirm/")
        case = case_of(world)
        assert case.state == "cancelado" and case.approved_at is None
        advance(10)
        assert Grant.objects.count() == 0 and case_of(world).state == "cancelado"

    def test_reject_closes_without_delivery(self, world):
        to_review()
        pk = case_of(world).pk
        world["revisora"].post(f"/api/v1/review/cases/{pk}/take/")
        assert world["revisora"].post(f"/api/v1/review/cases/{pk}/reject/").json()["state"] == "rechazado"
        advance(10)
        assert Grant.objects.count() == 0
        assert ContinuityCase.objects.count() == 1  # el mismo vencimiento no abre otro caso


class TestDelivery:
    """T09 y SPEC §11 bis: cada destinatario solo su paquete, con su código y la selección fijada."""

    def deliver(self, world):
        to_review()
        approve(world)
        advance(1)
        assert Grant.objects.count() == 0  # todavía en la espera de la demo
        advance(2)
        assert case_of(world).state == "entregado"
        return {g.person.name: g for g in Grant.objects.select_related("person")}

    def test_each_recipient_only_their_package_after_code(self, world):
        grants = self.deliver(world)
        assert set(grants) == {"Luis", "Marta"}
        luis, marta = world["luis"], world["marta"]
        gl, gm = grants["Luis"].pk, grants["Marta"].pk
        assert [g["title"] for g in luis.get("/api/v1/received/").json()] == ["Para Luis"]
        assert [g["title"] for g in marta.get("/api/v1/received/").json()] == ["Para Marta"]
        # Antes del código, nada
        assert luis.get(f"/api/v1/received/{gl}/").status_code == 404
        assert luis.get(f"/api/v1/received/{gl}/documents/{world['doc_a']['id']}/download/").status_code == 404
        # El código de Marta no abre lo de Luis, ni Luis puede abrir lo de Marta
        code_l = code_from_mail("Código de entrega:", "luis@prueba.test")
        code_m = code_from_mail("Código de entrega:", "marta@prueba.test")
        assert luis.post(f"/api/v1/received/{gl}/unlock/", {"code": code_m}, format="json").status_code == 404
        assert luis.post(f"/api/v1/received/{gm}/unlock/", {"code": code_m}, format="json").status_code == 404
        assert luis.post(f"/api/v1/received/{gl}/unlock/", {"code": code_l.lower()}, format="json").status_code == 200
        detail = luis.get(f"/api/v1/received/{gl}/").json()
        assert detail["message"] == "Para ti, Luis." and [d["title"] for d in detail["documents"]] == ["fotos"]
        assert detail["instructions"] == []
        d = luis.get(f"/api/v1/received/{gl}/documents/{world['doc_a']['id']}/download/")
        assert d.status_code == 200 and hashlib.sha256(d.content).digest() == hashlib.sha256(DOC_A).digest()
        assert luis.get(f"/api/v1/received/{gl}/documents/{world['diary']['id']}/download/").status_code == 404
        assert luis.get(f"/api/v1/received/{gm}/").status_code == 404
        assert luis.get(f"/api/v1/documents/{world['doc_a']['id']}/download/").status_code == 404  # no es su documento
        assert marta.post(f"/api/v1/received/{gm}/unlock/", {"code": code_m}, format="json").status_code == 200
        assert marta.get(f"/api/v1/received/{gm}/").json()["instructions"][0]["instructions"] == "Darla de baja."

    def test_selection_is_fixed_and_delivered_document_is_protected(self, world):
        grants = self.deliver(world)
        ana = world["ana"]
        ana.patch(f"/api/v1/packages/{world['pkg_a']['id']}/", {"documents": [world["doc_a"]["id"], world["diary"]["id"]]}, format="json")
        luis = world["luis"]
        gl = grants["Luis"].pk
        luis.post(f"/api/v1/received/{gl}/unlock/", {"code": code_from_mail("Código de entrega:", "luis@prueba.test")}, format="json")
        assert [d["title"] for d in luis.get(f"/api/v1/received/{gl}/").json()["documents"]] == ["fotos"]
        ana.patch(f"/api/v1/packages/{world['pkg_a']['id']}/", {"documents": []}, format="json")
        r = ana.delete(f"/api/v1/documents/{world['doc_a']['id']}/")
        assert r.status_code == 409 and r.json()["error"] == "delivered"

    def test_code_expires_and_revocation_removes_access(self, world):
        grants = self.deliver(world)
        luis = world["luis"]
        gl = grants["Luis"].pk
        luis.post(f"/api/v1/received/{gl}/unlock/", {"code": code_from_mail("Código de entrega:", "luis@prueba.test")}, format="json")
        code_m = code_from_mail("Código de entrega:", "marta@prueba.test")
        advance(31)  # el código de Marta caduca sin usarse; lo que Luis ya abrió sigue abierto
        assert world["marta"].post(f"/api/v1/received/{grants['Marta'].pk}/unlock/", {"code": code_m}, format="json").status_code == 404
        assert luis.get(f"/api/v1/received/{gl}/").status_code == 200
        world["ana"].post(f"/api/v1/people/{world['luis_p']['id']}/revoke/")
        assert luis.get("/api/v1/received/").json() == []
        assert luis.get(f"/api/v1/received/{gl}/").status_code == 404

    def test_not_accepted_person_gets_nothing(self, world, make_user, client_for):
        p = world["ana"].post("/api/v1/people/", {"name": "Pepa", "email": "pepa@prueba.test", "can_receive": True}, format="json").json()
        world["ana"].post("/api/v1/packages/", {"title": "Para Pepa", "recipient": p["id"]}, format="json")
        grants = self.deliver(world)
        assert "Pepa" not in grants


class TestClock:
    def test_clock_only_moves_in_demo_mode(self, settings):
        settings.DEMO_MODE = False
        with pytest.raises(PermissionError):
            clock.advance(days=1)
        with pytest.raises(CommandError):
            call_command("demo_clock", "--advance-days", "1", verbosity=0)

    def test_offset_ignored_without_demo_mode(self, settings):
        clock.advance(days=100)
        settings.DEMO_MODE = False
        assert clock.offset().total_seconds() == 0


class TestOneTimeSecret:
    """Nota de un solo uso: cifrada, solo tras la entrega y el código, se ve una vez y caduca a las 24 h."""

    NOTE = "Router de casa: clave WIFI-de-prueba-1234 (ficticia)"

    def prepare(self, world):
        r = world["ana"].patch(f"/api/v1/packages/{world['pkg_a']['id']}/", {"secret_label": "Acceso al router", "secret_note": self.NOTE}, format="json")
        assert r.status_code == 200
        assert r.json()["secret"] == {"label": "Acceso al router"}
        assert self.NOTE not in r.content.decode()  # ni el titular la vuelve a leer
        assert self.NOTE not in world["ana"].get(f"/api/v1/packages/{world['pkg_a']['id']}/").content.decode()
        from packages.models import PackageSecret
        assert self.NOTE.encode() not in bytes(PackageSecret.objects.get().blob)
        TestDelivery().deliver(world)
        return Grant.objects.get(person__name="Luis")

    def unlock(self, world, grant):
        code = code_from_mail("Código de entrega:", "luis@prueba.test")
        assert world["luis"].post(f"/api/v1/received/{grant.pk}/unlock/", {"code": code}, format="json").status_code == 200

    def test_view_once_then_gone(self, world):
        grant = self.prepare(world)
        luis = world["luis"]
        assert luis.post(f"/api/v1/received/{grant.pk}/secret/reveal/").status_code == 404  # sin abrir el paquete
        self.unlock(world, grant)
        info = luis.get(f"/api/v1/received/{grant.pk}/").json()["secret"]
        assert info["label"] == "Acceso al router" and info["state"] == "disponible" and info["expires_at"]
        assert self.NOTE not in repr(info)
        assert world["marta"].post(f"/api/v1/received/{grant.pk}/secret/reveal/").status_code == 404
        r = luis.post(f"/api/v1/received/{grant.pk}/secret/reveal/")
        assert r.status_code == 200 and r.json() == {"label": "Acceso al router", "text": self.NOTE}
        assert bytes(grant.secret.__class__.objects.get(grant=grant).blob) == b""
        again = luis.post(f"/api/v1/received/{grant.pk}/secret/reveal/")
        assert again.status_code == 410 and "ya se abrió" in again.json()["detail"]
        assert luis.get(f"/api/v1/received/{grant.pk}/").json()["secret"]["state"] == "vista"

    def test_expires_one_day_after_opening(self, world):
        grant = self.prepare(world)
        self.unlock(world, grant)
        advance(1.1)  # el planificador borra las notas caducadas
        from continuity.models import GrantSecret
        s = GrantSecret.objects.get(grant=grant)
        assert s.destroyed_at and bytes(s.blob) == b""
        r = world["luis"].post(f"/api/v1/received/{grant.pk}/secret/reveal/")
        assert r.status_code == 410 and "caducó" in r.json()["detail"]

    def test_owner_can_replace_or_remove(self, world):
        a = world["ana"]
        pk = world["pkg_a"]["id"]
        assert a.patch(f"/api/v1/packages/{pk}/", {"secret_note": "sin título"}, format="json").status_code == 400
        a.patch(f"/api/v1/packages/{pk}/", {"secret_label": "Nota", "secret_note": "uno"}, format="json")
        a.patch(f"/api/v1/packages/{pk}/", {"secret_label": "Nota", "secret_note": "dos"}, format="json")
        from packages.models import PackageSecret
        assert PackageSecret.objects.get().version == 2
        assert a.patch(f"/api/v1/packages/{pk}/", {"remove_secret": True}, format="json").json()["secret"] is None


def test_el_planificador_en_bucle_sobrevive_a_una_caida_de_la_base_de_datos(monkeypatch):
    """Con --loop, un fallo de PostgreSQL (p. ej., al reiniciarlo) no cierra el planificador: reintenta."""
    from io import StringIO

    from django.db import OperationalError

    from continuity.management.commands import run_scheduler

    calls = {"n": 0}

    def tick():
        calls["n"] += 1
        if calls["n"] == 1:
            raise OperationalError("terminating connection due to administrator command")
        if calls["n"] == 3:
            raise KeyboardInterrupt  # fin de la prueba
        return {"abiertos": 0, "avisos": 0, "a_revision": 0, "entregados": 0}

    monkeypatch.setattr(run_scheduler.services, "tick", tick)
    monkeypatch.setattr(run_scheduler.time, "sleep", lambda s: None)
    closed = []
    # La prueba corre dentro de una transacción: no se cierra la conexión de verdad.
    monkeypatch.setattr(run_scheduler.connections, "close_all", lambda: closed.append(True))
    out, err = StringIO(), StringIO()
    with pytest.raises(KeyboardInterrupt):
        call_command("run_scheduler", "--loop", "5", stdout=out, stderr=err)
    assert "se reintenta en 5 s" in err.getvalue()
    assert "casos abiertos 0" in out.getvalue()
    assert closed == [True]  # se descartan las conexiones rotas antes de reintentar

    # Sin --loop (una pasada), el error sí se propaga.
    calls["n"] = 0
    with pytest.raises(OperationalError):
        call_command("run_scheduler", stdout=StringIO(), stderr=StringIO())
