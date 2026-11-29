"""Verificación del correo (manual «Login y sesiones», §9; SPEC §13.2). Escritas antes del código.

Mismo patrón que la recuperación: código aleatorio, solo su hash en la base de datos, caducidad de 24 horas y un solo
uso. Diferencias deliberadas: se pide y se confirma con la sesión abierta (no añade rutas públicas), cinco intentos
fallidos anulan el código y la versión real, que no envía correos, lo dice en vez de fingir una verificación.
"""

import hashlib
import re
from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from accounts.models import User

pytestmark = pytest.mark.django_db

REQUEST = "/api/v1/auth/email/verification/"
CONFIRM = "/api/v1/auth/email/verification/confirm/"
CODE = re.compile(r"\b[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}\b")


def code_from_mail(index=-1):
    match = CODE.search(mail.outbox[index].body)
    assert match, mail.outbox[index].body
    return match.group(0)


@pytest.fixture
def ana(make_user):
    return make_user("ana")


@pytest.fixture
def client(ana, client_for):
    return client_for(ana)


def test_both_routes_require_a_session(db):
    from rest_framework.test import APIClient

    anon = APIClient()
    assert anon.post(REQUEST, {}, format="json").status_code == 401
    assert anon.post(CONFIRM, {"code": "AAAAA-AAAAA"}, format="json").status_code == 401


def test_request_mails_a_code_to_the_own_address_and_never_returns_it(client, ana):
    r = client.post(REQUEST, {}, format="json")
    assert r.status_code == 202, r.content
    assert len(mail.outbox) == 1 and mail.outbox[0].to == [ana.email]
    code = code_from_mail()
    assert code not in r.content.decode()
    ana.refresh_from_db()
    assert ana.email_verified_at is None
    assert ana.email_verification_hash == hashlib.sha256(code.encode()).hexdigest()
    assert code not in str({f.name: getattr(ana, f.name) for f in User._meta.fields})


def test_confirm_marks_the_email_verified_once(client, ana):
    client.post(REQUEST, {}, format="json")
    code = code_from_mail()
    r = client.post(CONFIRM, {"code": code.lower()}, format="json")  # se acepta en minúsculas
    assert r.status_code == 200, r.content
    ana.refresh_from_db()
    assert ana.email_verified_at is not None and ana.email_verification_hash == ""
    me = client.get("/api/v1/auth/me/").json()
    assert me["email_verified_at"] is not None
    assert set(me["user"]) == {"id", "email", "display_name", "role"}  # publicUser no cambia
    again = client.post(CONFIRM, {"code": code}, format="json")
    assert again.status_code == 400 and again.json()["code"] == "invalid_code"


def test_wrong_code_and_five_failures_void_the_code(client, ana):
    client.post(REQUEST, {}, format="json")
    good = code_from_mail()
    for _ in range(5):
        r = client.post(CONFIRM, {"code": "ZZZZZ-ZZZZZ"}, format="json")
        assert r.status_code == 400 and r.json()["code"] == "invalid_code"
    assert client.post(CONFIRM, {"code": good}, format="json").status_code == 400
    ana.refresh_from_db()
    assert ana.email_verified_at is None


def test_expired_code_is_rejected(client, ana):
    client.post(REQUEST, {}, format="json")
    code = code_from_mail()
    User.objects.filter(pk=ana.pk).update(email_verification_expires=timezone.now() - timedelta(seconds=1))
    assert client.post(CONFIRM, {"code": code}, format="json").status_code == 400


def test_code_lasts_24_hours(client, ana):
    before = timezone.now()
    client.post(REQUEST, {}, format="json")
    ana.refresh_from_db()
    assert timedelta(hours=23, minutes=59) < ana.email_verification_expires - before <= timedelta(hours=24, seconds=5)


def test_a_new_request_replaces_the_previous_code(client):
    client.post(REQUEST, {}, format="json")
    first = code_from_mail()
    client.post(REQUEST, {}, format="json")
    second = code_from_mail()
    assert first != second
    assert client.post(CONFIRM, {"code": first}, format="json").status_code == 400
    assert client.post(CONFIRM, {"code": second}, format="json").status_code == 200


def test_another_accounts_code_does_not_verify_mine(client, ana, make_user, client_for):
    bruno = client_for(make_user("bruno"))
    bruno.post(REQUEST, {}, format="json")
    assert client.post(CONFIRM, {"code": code_from_mail()}, format="json").status_code == 400
    ana.refresh_from_db()
    assert ana.email_verified_at is None


def test_already_verified_does_not_send_another(client):
    client.post(REQUEST, {}, format="json")
    client.post(CONFIRM, {"code": code_from_mail()}, format="json")
    r = client.post(REQUEST, {}, format="json")
    assert r.status_code == 409 and r.json()["code"] == "already_verified"
    assert len(mail.outbox) == 1


def test_real_version_says_it_cannot_send_mail(client, settings):
    settings.LEGADO_MODE = "real"
    r = client.post(REQUEST, {}, format="json")
    assert r.status_code == 409 and r.json()["code"] == "email_unavailable"
    assert len(mail.outbox) == 0
