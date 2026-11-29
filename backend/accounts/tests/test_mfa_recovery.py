"""Recuperación asistida de la verificación en dos pasos: se intenta saltar por todos los caminos razonables."""

import datetime as dt

import pyotp
import pytest
from django.core import mail
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from accounts import mfa
from accounts.models import MfaRecoveryRequest, User
from conftest import PASSWORD

LOGIN = "/api/v1/auth/login/"
REQUEST = "/api/v1/auth/login/mfa/recovery/"
LIST = "/api/v1/auth/mfa/recovery/requests/"


@pytest.fixture(autouse=True)
def keyring(tmp_path, settings):
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


def code_for(secret, offset=0):
    totp = pyotp.TOTP(secret)
    return totp.generate_otp(totp.timecode(timezone.now()) + offset)


@pytest.fixture
def world(make_user, client_for):
    ana = make_user("ana")
    client = client_for(ana)
    secret = client.post("/api/v1/auth/mfa/setup/", {"current_password": PASSWORD}, format="json").json()["secret"]
    confirm = client.post("/api/v1/auth/mfa/confirm/", {"code": code_for(secret)}, format="json")
    assert confirm.status_code == 200
    revisora = make_user("revisora", role="revisor")
    return {"ana": ana, "client": client, "secret": secret, "backup": confirm.json()["backup_codes"], "revisora": client_for(revisora), "revisora_user": revisora}


def challenge(email="ana@prueba.test", password=PASSWORD):
    return APIClient().post(LOGIN, {"email": email, "password": password}, format="json").json().get("challenge")


def ask(email="ana@prueba.test"):
    return APIClient().post(REQUEST, {"challenge": challenge(email)}, format="json")


def move_clock(days):
    """Adelanta las fechas de la solicitud como si hubiera pasado el tiempo (sin depender del reloj de la demo)."""
    for req in MfaRecoveryRequest.objects.all():
        req.available_at -= dt.timedelta(days=days)
        req.created_at -= dt.timedelta(days=days)
        req.save()


def test_needs_the_password_first(world):
    assert APIClient().post(REQUEST, {"challenge": "inventado"}, format="json").status_code == 400
    assert challenge(password="no-es-la-clave-buena") is None
    assert not MfaRecoveryRequest.objects.exists()


def test_request_waits_notifies_and_is_idempotent(world, settings):
    r = ask()
    assert r.status_code == 200 and r.json()["created"] is True
    req = MfaRecoveryRequest.objects.get()
    assert req.available_at - req.created_at == dt.timedelta(days=settings.MFA_RECOVERY_WAIT_DAYS)
    assert len(mail.outbox) == 1 and "ana@prueba.test" in mail.outbox[0].to and "(demo)" in mail.outbox[0].subject
    again = ask()
    assert again.json()["created"] is False and MfaRecoveryRequest.objects.count() == 1
    # Pedirla no da acceso ni desactiva nada
    world["ana"].refresh_from_db()
    assert mfa.is_enabled(world["ana"])
    assert "token" not in again.json()


def test_cannot_be_approved_before_the_wait(world):
    ask()
    req = MfaRecoveryRequest.objects.get()
    r = world["revisora"].post(f"{LIST}{req.pk}/approve/", {"evidence": "Comprobación ficticia completa."}, format="json")
    assert r.status_code == 409
    world["ana"].refresh_from_db()
    assert mfa.is_enabled(world["ana"])


def test_reviewer_approves_after_the_wait_and_all_sessions_close(world, client_for):
    ana = world["ana"]
    ask()
    move_clock(8)
    listed = world["revisora"].get(LIST).json()
    assert listed[0]["ready"] is True and set(listed[0]) == {"id", "display_name", "created_at", "available_at", "ready"}
    short = world["revisora"].post(f"{LIST}{listed[0]['id']}/approve/", {"evidence": "corta"}, format="json")
    assert short.status_code == 400
    ok = world["revisora"].post(f"{LIST}{listed[0]['id']}/approve/", {"evidence": "Identidad comprobada (simulación)."}, format="json")
    assert ok.status_code == 200 and ok.json()["state"] == "aprobada"
    ana.refresh_from_db()
    assert not mfa.is_enabled(ana) and not ana.sessions.exists()
    req = MfaRecoveryRequest.objects.get()
    assert req.evidence.startswith("[SIMULACIÓN") and req.reviewer == world["revisora_user"]
    # Ya entra con la contraseña sola
    assert APIClient().post(LOGIN, {"email": ana.email, "password": PASSWORD}, format="json").json().get("user")


def test_only_reviewers_and_never_about_themselves(world, make_user, client_for):
    ask()
    move_clock(8)
    req = MfaRecoveryRequest.objects.get()
    titular = client_for(make_user("bruno"))
    assert titular.get(LIST).status_code == 403
    assert titular.post(f"{LIST}{req.pk}/approve/", {"evidence": "Me apruebo yo mismo."}, format="json").status_code == 403
    assert APIClient().get(LIST).status_code == 401
    # Una revisora con su propia solicitud no la ve ni puede resolverla
    revisora = world["revisora_user"]
    own = MfaRecoveryRequest.objects.create(user=revisora, created_at=timezone.now(), available_at=timezone.now())
    assert all(item["id"] != own.pk for item in world["revisora"].get(LIST).json())
    r = world["revisora"].post(f"{LIST}{own.pk}/approve/", {"evidence": "Me apruebo a mí misma."}, format="json")
    assert r.status_code == 409


def test_owner_with_the_phone_cancels_it_by_signing_in(world):
    ask()
    ch = challenge()
    r = APIClient().post("/api/v1/auth/login/mfa/", {"challenge": ch, "code": code_for(world["secret"], offset=1)}, format="json")
    assert r.status_code == 200
    assert MfaRecoveryRequest.objects.get().state == "cancelada"
    move_clock(8)
    assert world["revisora"].get(LIST).json() == []


def test_owner_can_cancel_from_an_open_session(world, client_for):
    # Sesión abierta del titular (entra con su móvil); después alguien con la contraseña pide la recuperación
    client = APIClient()
    token = [m.value for n, m in APIClient().post("/api/v1/auth/login/mfa/", {"challenge": challenge(), "code": code_for(world["secret"], offset=1)}, format="json").cookies.items() if n.endswith("session")][0]
    ask()
    client.cookies["session"] = token
    status = client.get("/api/v1/auth/mfa/").json()
    assert status["recovery_request"] is not None
    assert client.post("/api/v1/auth/mfa/recovery/cancel/", {}, format="json").status_code == 204
    assert client.get("/api/v1/auth/mfa/").json()["recovery_request"] is None
    assert client.post("/api/v1/auth/mfa/recovery/cancel/", {}, format="json").status_code == 409


def test_rejection_keeps_mfa_on(world):
    ask()
    req = MfaRecoveryRequest.objects.get()
    r = world["revisora"].post(f"{LIST}{req.pk}/reject/", {"evidence": "No se ha podido comprobar (simulación)."}, format="json")
    assert r.status_code == 200 and r.json()["state"] == "rechazada"
    world["ana"].refresh_from_db()
    assert mfa.is_enabled(world["ana"])
    # Resuelta: no se puede aprobar después
    assert world["revisora"].post(f"{LIST}{req.pk}/approve/", {"evidence": "Intento posterior."}, format="json").status_code == 404


def test_cancelling_after_an_approval_never_hides_it(world):
    """Cancelación y aprobación a la vez: la cancelación es condicional y no pisa una solicitud ya aprobada."""
    ask()
    move_clock(8)
    req = MfaRecoveryRequest.objects.get()
    world["revisora"].post(f"{LIST}{req.pk}/approve/", {"evidence": "Identidad comprobada (simulación)."}, format="json")
    assert mfa.cancel_recovery(world["ana"]) is False
    assert MfaRecoveryRequest.objects.get().state == "aprobada"


def test_changing_the_password_annuls_the_request(world, client_for):
    from accounts import recovery

    ana = world["ana"]
    ask()
    code = recovery.issue(ana)
    r = APIClient().post("/api/v1/auth/recover/", {"email": ana.email, "recovery_code": code, "new_password": "otra-clave-nueva-y-larga"}, format="json")
    assert r.status_code == 200
    assert MfaRecoveryRequest.objects.get().state == "cancelada"


def test_a_stale_request_cannot_be_approved_after_mfa_changes(world):
    """Si la cuenta reconfigura la MFA (u otra vía cambia su contraseña sin pasar por las vistas), la huella ya no
    coincide: aprobar la anula en vez de desactivar la MFA nueva."""
    ana = world["ana"]
    ask()
    move_clock(8)
    ana.refresh_from_db()
    ana.mfa_enabled_at = timezone.now()  # MFA reactivada con un móvil nuevo
    ana.save(update_fields=["mfa_enabled_at"])
    req = MfaRecoveryRequest.objects.get()
    r = world["revisora"].post(f"{LIST}{req.pk}/approve/", {"evidence": "Identidad comprobada (simulación)."}, format="json")
    assert r.status_code == 409
    ana.refresh_from_db()
    assert mfa.is_enabled(ana)
    assert MfaRecoveryRequest.objects.get().state == "cancelada"


def test_disabling_mfa_cancels_the_pending_request(world):
    ask()
    # Desde la sesión que ya tenía abierta (la de la activación), con contraseña y un código de respaldo
    r = world["client"].post("/api/v1/auth/mfa/disable/", {"current_password": PASSWORD, "code": world["backup"][0]}, format="json")
    assert r.status_code == 204
    assert MfaRecoveryRequest.objects.get().state == "cancelada"


def test_only_one_request_per_day(world):
    ask()
    mfa.cancel_recovery(world["ana"])
    r = ask()
    assert r.status_code == 429 and r.json()["error"] == "recovery_cooldown"
    assert len(mail.outbox) == 1  # no se envían avisos repetidos


def test_not_offered_in_the_real_version(world, settings):
    settings.LEGADO_MODE = "real"
    r = ask()
    assert r.status_code == 404 and r.json()["error"] == "not_available"
    assert not MfaRecoveryRequest.objects.exists() and mail.outbox == []


def test_insurer_cannot_see_or_decide(world, make_user, client_for):
    ask()
    insurer = client_for(make_user("aseg", role="aseguradora"))
    req = MfaRecoveryRequest.objects.get()
    assert insurer.get(LIST).status_code == 403
    assert insurer.post(f"{LIST}{req.pk}/reject/", {"evidence": "No soy revisora."}, format="json").status_code == 403


def test_challenge_of_another_account_or_garbage_is_refused(world, make_user):
    bruno = make_user("bruno")  # sin MFA: su acceso no da reto
    assert challenge(email=bruno.email) is None
    assert APIClient().post(REQUEST, {"challenge": ""}, format="json").status_code == 400
    assert not MfaRecoveryRequest.objects.filter(user=bruno).exists()


def test_activity_records_the_whole_process(world):
    from core.models import AuditEvent

    ask()
    move_clock(8)
    req = MfaRecoveryRequest.objects.get()
    world["revisora"].post(f"{LIST}{req.pk}/approve/", {"evidence": "Identidad comprobada (simulación)."}, format="json")
    actions = list(AuditEvent.objects.filter(owner=world["ana"]).values_list("action", flat=True))
    assert "mfa.recuperacion_pedida" in actions and "mfa.recuperacion_aprobada" in actions
