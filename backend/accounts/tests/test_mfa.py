"""Verificación en dos pasos (TOTP): se intenta saltar por todos los caminos razonables."""

import datetime as dt

import pyotp
import pytest
from django.core.management import call_command
from django.utils import timezone
from knox.models import AuthToken
from rest_framework.test import APIClient

from accounts import mfa
from accounts.models import MfaBackupCode, User
from conftest import PASSWORD

LOGIN = "/api/v1/auth/login/"
LOGIN_MFA = "/api/v1/auth/login/mfa/"


@pytest.fixture(autouse=True)
def keyring(tmp_path, settings):
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


def code_for(secret, when=None, offset=0):
    totp = pyotp.TOTP(secret)
    return totp.generate_otp(totp.timecode(when or timezone.now()) + offset)


def enable(client):
    setup = client.post("/api/v1/auth/mfa/setup/", {"current_password": PASSWORD}, format="json")
    assert setup.status_code == 200, setup.content
    secret = setup.json()["secret"]
    confirm = client.post("/api/v1/auth/mfa/confirm/", {"code": code_for(secret)}, format="json")
    assert confirm.status_code == 200, confirm.content
    return secret, confirm.json()["backup_codes"]


def first_step(email=f"ana@prueba.test", password=PASSWORD):
    return APIClient().post(LOGIN, {"email": email, "password": password}, format="json")


@pytest.fixture
def ana(make_user, client_for):
    user = make_user("ana")
    return user, client_for(user)


def test_setup_needs_password_and_does_not_enable_until_confirmed(ana):
    user, client = ana
    bad = client.post("/api/v1/auth/mfa/setup/", {"current_password": "otra-cosa-larga"}, format="json")
    assert bad.status_code == 400
    ok = client.post("/api/v1/auth/mfa/setup/", {"current_password": PASSWORD}, format="json")
    body = ok.json()
    assert ok.status_code == 200 and body["otpauth_uri"].startswith("otpauth://totp/")
    assert set("".join(body["qr"])) <= {"0", "1"} and len(body["qr"]) >= 21
    user.refresh_from_db()
    assert not mfa.is_enabled(user)
    assert client.get("/api/v1/auth/mfa/").json()["enabled"] is False
    # Sin confirmar, entrar sigue siendo con contraseña sola
    assert "token" in first_step().json()


def test_wrong_confirmation_code_does_not_enable(ana):
    user, client = ana
    secret = client.post("/api/v1/auth/mfa/setup/", {"current_password": PASSWORD}, format="json").json()["secret"]
    wrong = str((int(code_for(secret)) + 1) % 1_000_000).zfill(6)
    assert client.post("/api/v1/auth/mfa/confirm/", {"code": wrong}, format="json").status_code == 400
    user.refresh_from_db()
    assert not mfa.is_enabled(user)


def test_secret_is_stored_encrypted_never_in_clear(ana):
    user, client = ana
    secret, codes = enable(client)
    user.refresh_from_db()
    assert secret not in user.mfa_secret and secret not in user.mfa_pending
    assert user.mfa_pending == ""
    stored = list(MfaBackupCode.objects.filter(user=user).values_list("code_hash", flat=True))
    assert len(stored) == 10 and not any(c.replace("-", "") in h for c in codes for h in stored)


def test_login_with_mfa_gives_no_token_until_second_factor(ana):
    user, client = ana
    secret, _ = enable(client)
    before = AuthToken.objects.filter(user=user).count()
    step1 = first_step()
    body = step1.json()
    assert step1.status_code == 200 and body["mfa_required"] is True and "token" not in body
    assert AuthToken.objects.filter(user=user).count() == before
    # El reto por sí solo no autentica nada
    anon = APIClient()
    anon.credentials(HTTP_AUTHORIZATION=f"Token {body['challenge']}")
    assert anon.get("/api/v1/auth/me/").status_code == 401
    # (el código de la activación ya está gastado: se usa el del intervalo siguiente)
    step2 = APIClient().post(LOGIN_MFA, {"challenge": body["challenge"], "code": code_for(secret, offset=1)}, format="json")
    assert step2.status_code == 200 and "token" in step2.json()


def test_wrong_password_never_reaches_second_step(ana):
    _, client = ana
    enable(client)
    r = first_step(password="no-es-la-clave-buena")
    assert r.status_code == 400 and "challenge" not in r.json()


def test_code_cannot_be_reused(ana):
    _, client = ana
    secret, _ = enable(client)
    # El código de la confirmación ya está usado: un código posterior sí vale, el mismo no
    challenge = first_step().json()["challenge"]
    code = code_for(secret, offset=1)
    assert APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": code}, format="json").status_code == 200
    challenge = first_step().json()["challenge"]
    again = APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": code}, format="json")
    assert again.status_code == 400


def test_old_codes_and_bad_challenges_are_rejected(ana, settings):
    user, client = ana
    secret, _ = enable(client)
    challenge = first_step().json()["challenge"]
    old = code_for(secret, when=timezone.now() - dt.timedelta(minutes=5))
    assert APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": old}, format="json").status_code == 400
    forged = challenge[:-4] + ("AAAA" if not challenge.endswith("AAAA") else "BBBB")
    r = APIClient().post(LOGIN_MFA, {"challenge": forged, "code": code_for(secret, offset=1)}, format="json")
    assert r.status_code == 400 and r.json()["error"] == "mfa_expired"


def test_challenge_expires_and_dies_if_password_changes(ana, monkeypatch):
    user, client = ana
    secret, _ = enable(client)
    challenge = first_step().json()["challenge"]
    monkeypatch.setattr(mfa, "CHALLENGE_MAX_AGE", -1)
    r = APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": code_for(secret, offset=1)}, format="json")
    assert r.status_code == 400 and r.json()["error"] == "mfa_expired"
    monkeypatch.setattr(mfa, "CHALLENGE_MAX_AGE", 300)
    challenge = first_step().json()["challenge"]
    user.set_password("otra-clave-distinta-larga")
    user.save()
    r = APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": code_for(secret, offset=1)}, format="json")
    assert r.status_code == 400 and r.json()["error"] == "mfa_expired"


def test_backup_code_works_once(ana):
    _, client = ana
    _, codes = enable(client)
    challenge = first_step().json()["challenge"]
    assert APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": codes[0].lower()}, format="json").status_code == 200
    challenge = first_step().json()["challenge"]
    assert APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": codes[0]}, format="json").status_code == 400
    assert client.get("/api/v1/auth/mfa/").json()["backup_codes_left"] == 9


def test_challenge_of_one_account_does_not_open_another(make_user, client_for):
    ana, bruno = make_user("ana"), make_user("bruno")
    secret_ana, _ = enable(client_for(ana))
    enable(client_for(bruno))
    challenge_bruno = first_step(email=bruno.email).json()["challenge"]
    r = APIClient().post(LOGIN_MFA, {"challenge": challenge_bruno, "code": code_for(secret_ana, offset=1)}, format="json")
    assert r.status_code == 400


def test_disable_needs_password_and_code(ana):
    user, client = ana
    secret, codes = enable(client)
    assert client.post("/api/v1/auth/mfa/disable/", {"current_password": "mala-clave-larga", "code": code_for(secret, offset=1)}, format="json").status_code == 400
    assert client.post("/api/v1/auth/mfa/disable/", {"current_password": PASSWORD, "code": "000000"}, format="json").status_code == 400
    ok = client.post("/api/v1/auth/mfa/disable/", {"current_password": PASSWORD, "code": codes[1]}, format="json")
    assert ok.status_code == 204
    user.refresh_from_db()
    assert not mfa.is_enabled(user) and user.mfa_secret == "" and not MfaBackupCode.objects.filter(user=user).exists()
    assert "token" in first_step().json()


def test_new_backup_codes_replace_old_ones(ana):
    _, client = ana
    _, old = enable(client)
    assert client.post("/api/v1/auth/mfa/backup-codes/", {"current_password": "mala-clave-larga"}, format="json").status_code == 400
    new = client.post("/api/v1/auth/mfa/backup-codes/", {"current_password": PASSWORD}, format="json").json()["backup_codes"]
    assert len(new) == 10 and not set(new) & set(old)
    challenge = first_step().json()["challenge"]
    assert APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": old[2]}, format="json").status_code == 400


def test_second_step_is_throttled_per_account(ana):
    _, client = ana
    enable(client)
    challenge = first_step().json()["challenge"]
    codes = [APIClient().post(LOGIN_MFA, {"challenge": challenge, "code": "123456"}, format="json").status_code for _ in range(7)]
    assert 429 in codes


def test_management_needs_session(db):
    anon = APIClient()
    for path in ("/api/v1/auth/mfa/setup/", "/api/v1/auth/mfa/confirm/", "/api/v1/auth/mfa/disable/", "/api/v1/auth/mfa/backup-codes/"):
        assert anon.post(path, {}, format="json").status_code == 401
    assert anon.get("/api/v1/auth/mfa/").status_code == 401


def test_activity_records_mfa_without_secrets(ana):
    user, client = ana
    secret, codes = enable(client)
    events = client.get("/api/v1/me/events/").json() if client.get("/api/v1/me/events/").status_code == 200 else []
    from core.models import AuditEvent

    actions = set(AuditEvent.objects.filter(owner=user).values_list("action", flat=True))
    assert "mfa.activada" in actions
    assert secret not in str(events) and codes[0] not in str(events)
