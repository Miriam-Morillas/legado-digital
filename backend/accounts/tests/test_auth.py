"""T01: registro, acceso, cierre de sesión y recuperación por el canal de desarrollo."""

from datetime import timedelta

import pytest
from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts import sessions
from accounts.models import Session, User
from accounts.reset import make_code, user_for_code
from core.models import AuditEvent

from conftest import PASSWORD

pytestmark = pytest.mark.django_db

REGISTER = "/api/v1/auth/register/"
LOGIN = "/api/v1/auth/login/"
LOGOUT = "/api/v1/auth/logout/"
LOGOUT_ALL = "/api/v1/auth/logout-all/"
ME = "/api/v1/auth/me/"
RESET = "/api/v1/auth/password-reset/"
CONFIRM = "/api/v1/auth/password-reset/confirm/"


def post(path, data, client=None):
    return (client or APIClient()).post(path, data, format="json")


class TestRegister:
    def test_creates_titular_and_opens_a_cookie_session(self):
        r = post(REGISTER, {"email": " Nueva@Prueba.TEST ", "display_name": "Nueva", "password": PASSWORD})
        assert r.status_code == 201
        body = r.json()
        assert body["user"] == {"id": body["user"]["id"], "email": "nueva@prueba.test", "display_name": "Nueva", "role": "titular"}
        assert "token" not in body and r.cookies[sessions.cookie_name()].value  # el token solo va en la cookie
        assert r["Cache-Control"] == "no-store"
        user = User.objects.get(email="nueva@prueba.test")
        assert user.password.startswith("argon2")
        assert AuditEvent.objects.filter(actor=user, action="cuenta.creada").exists()

    def test_cannot_choose_role(self):
        r = post(REGISTER, {"email": "x@prueba.test", "display_name": "X", "password": PASSWORD, "role": "revisor"})
        assert r.status_code == 201
        assert User.objects.get(email="x@prueba.test").role == "titular"

    @pytest.mark.parametrize("password", ["corta", "123456789012345", "password1234", "nueva@prueba.test"])
    def test_rejects_weak_passwords(self, password):
        r = post(REGISTER, {"email": "nueva@prueba.test", "display_name": "Nueva", "password": password})
        assert r.status_code == 400
        assert "password" in r.json()["fields"]
        assert not User.objects.filter(email="nueva@prueba.test").exists()

    def test_duplicate_email_ignores_case(self, make_user):
        make_user("ana")
        r = post(REGISTER, {"email": "ANA@prueba.test", "display_name": "Otra", "password": PASSWORD})
        assert r.status_code == 400
        assert "email" in r.json()["fields"]
        assert User.objects.filter(email="ana@prueba.test").count() == 1

    def test_invalid_email(self):
        assert post(REGISTER, {"email": "no-es-correo", "display_name": "N", "password": PASSWORD}).status_code == 400


class TestLoginLogout:
    def test_login_opens_a_session_stored_only_as_hash(self, make_user):
        user = make_user("ana")
        r = post(LOGIN, {"email": "ANA@prueba.test", "password": PASSWORD})
        assert r.status_code == 200
        token = r.cookies[sessions.cookie_name()].value
        assert len(token) >= 43
        stored = Session.objects.get(user=user)
        assert stored.id == sessions.hash_token(token) and token not in stored.id
        assert stored.expires_at > timezone.now()
        assert AuditEvent.objects.filter(actor=user, action="sesion.iniciada").exists()

    def test_wrong_password_and_unknown_user_give_same_answer(self, make_user):
        user = make_user("ana")
        wrong = post(LOGIN, {"email": "ana@prueba.test", "password": "otra-clave-incorrecta"})
        unknown = post(LOGIN, {"email": "nadie@prueba.test", "password": "otra-clave-incorrecta"})
        assert wrong.status_code == unknown.status_code == 401
        assert wrong.json() == unknown.json() == {"error": "Correo o contraseña incorrectos.", "code": "invalid_credentials"}
        assert "token" not in wrong.json()
        assert AuditEvent.objects.filter(actor=user, action="sesion.intento_fallido").count() == 1

    def test_inactive_user_cannot_login(self, make_user):
        user = make_user("ana")
        user.is_active = False
        user.save()
        assert post(LOGIN, {"email": user.email, "password": PASSWORD}).status_code == 401

    def test_me_requires_valid_token(self, make_user, client_for):
        assert APIClient().get(ME).status_code == 401
        bad = APIClient()
        bad.cookies[sessions.cookie_name()] = "noesunasesionvalida0000000000000000000000000"
        assert bad.get(ME).status_code == 401
        client = client_for(make_user("ana"))
        r = client.get(ME)
        assert r.status_code == 200
        assert r.json()["user"]["email"] == "ana@prueba.test"

    def test_logout_revokes_token_on_server(self, make_user, client_for):
        user = make_user("ana")
        client = client_for(user)
        assert client.post(LOGOUT).status_code == 204
        assert client.get(ME).status_code == 401
        assert not Session.objects.filter(user=user).exists()
        assert AuditEvent.objects.filter(actor=user, action="sesion.cerrada").exists()

    def test_logout_only_closes_that_session(self, make_user, client_for):
        user = make_user("ana")
        first, second = client_for(user), client_for(user)
        first.post(LOGOUT)
        assert first.get(ME).status_code == 401
        assert second.get(ME).status_code == 200

    def test_logout_all_closes_every_session(self, make_user, client_for):
        user = make_user("ana")
        first, second = client_for(user), client_for(user)
        assert first.post(LOGOUT_ALL).status_code == 204
        assert first.get(ME).status_code == 401
        assert second.get(ME).status_code == 401

    def test_expired_token_is_rejected_and_deleted(self, make_user, client_for):
        user = make_user("ana")
        client = client_for(user)
        Session.objects.filter(user=user).update(expires_at=timezone.now() - timedelta(seconds=1))
        assert client.get(ME).status_code == 401
        assert not Session.objects.filter(user=user).exists()

    def test_token_never_lives_beyond_max_ttl(self, make_user, client_for):
        user = make_user("ana")
        client = client_for(user)
        Session.objects.filter(user=user).update(created_at=timezone.now() - timedelta(days=30, minutes=1))
        # Aunque su caducidad deslizante (7 días) no haya llegado, a los 30 días se rechaza y se borra.
        r = client.get(ME)
        assert r.status_code == 401
        assert not Session.objects.filter(user=user).exists()

    def test_old_sessions_are_revoked_beyond_limit(self, make_user, client_for):
        from django.core.cache import cache

        user = make_user("ana")
        clients = []
        for _ in range(11):
            cache.clear()  # aquí no se prueba el límite de intentos
            clients.append(client_for(user))
        assert Session.objects.filter(user=user).count() == 10
        assert clients[0].get(ME).status_code == 401
        assert clients[-1].get(ME).status_code == 200

    def test_public_endpoints_ignore_stale_token(self, make_user):
        make_user("ana")
        client = APIClient()
        client.cookies[sessions.cookie_name()] = "caducado"
        assert client.post(LOGIN, {"email": "ana@prueba.test", "password": PASSWORD}, format="json").status_code == 200
        assert client.get("/api/v1/health/").status_code == 200


class TestThrottling:
    def test_repeated_failures_against_one_account_are_limited(self, make_user):
        make_user("ana")
        codes = [post(LOGIN, {"email": "ana@prueba.test", "password": f"incorrecta-{i}-xxxx"}).status_code for i in range(6)]
        assert codes[:5] == [401] * 5
        assert codes[5] == 429
        # El bloqueo también afecta a la contraseña correcta mientras dura.
        assert post(LOGIN, {"email": "ana@prueba.test", "password": PASSWORD}).status_code == 429


class TestPasswordReset:
    def test_unknown_email_same_answer_and_no_mail(self):
        r = post(RESET, {"email": "nadie@prueba.test"})
        assert r.status_code == 202
        assert len(mail.outbox) == 0

    def test_known_email_receives_code_in_dev_mailbox(self, make_user):
        user = make_user("ana")
        r = post(RESET, {"email": "ANA@prueba.test"})
        assert r.status_code == 202
        assert r.json() == post(RESET, {"email": "nadie@prueba.test"}).json()
        assert len(mail.outbox) == 1
        message = mail.outbox[0]
        assert message.to == ["ana@prueba.test"]
        # El código lleva la hora en segundos: compararlo con otro generado después falla si cambia el segundo
        # (era la prueba intermitente). Lo que importa es que el código del mensaje sea válido para esta cuenta.
        code = message.body.split("Código de recuperación:")[1].split()[0]
        assert user_for_code(code) == user
        assert "legado.invalid" in message.from_email
        assert AuditEvent.objects.filter(actor=user, action="contrasena.recuperacion_pedida").exists()

    def test_full_recovery_revokes_sessions_and_code_is_single_use(self, make_user, client_for):
        user = make_user("ana")
        session = client_for(user)
        post(RESET, {"email": user.email})
        code = mail.outbox[0].body.split("Código de recuperación:")[1].split()[0]
        new_password = "otra-clave-nueva-y-larga"
        r = post(CONFIRM, {"code": code, "new_password": new_password})
        assert r.status_code == 200, r.content
        assert session.get(ME).status_code == 401
        assert post(LOGIN, {"email": user.email, "password": PASSWORD}).status_code == 401
        assert post(LOGIN, {"email": user.email, "password": new_password}).status_code == 200
        again = post(CONFIRM, {"code": code, "new_password": "una-tercera-clave-larga"})
        assert again.status_code == 400
        assert again.json()["code"] == "invalid_code"

    @pytest.mark.parametrize("code", ["", "sin-punto", "MQ.token-falso", "!!.x", "OTk5OTk.abc-def"])
    def test_invalid_codes(self, make_user, code):
        make_user("ana")
        r = post(CONFIRM, {"code": code, "new_password": "otra-clave-nueva-y-larga"})
        assert r.status_code == 400

    def test_weak_new_password_is_rejected_and_code_still_valid(self, make_user):
        user = make_user("ana")
        code = make_code(user)
        assert post(CONFIRM, {"code": code, "new_password": "123"}).status_code == 400
        assert post(CONFIRM, {"code": code, "new_password": "otra-clave-nueva-y-larga"}).status_code == 200

    def test_expired_code(self, make_user):
        user = make_user("ana")
        code = make_code(user)
        with override_settings(PASSWORD_RESET_TIMEOUT=-1):
            assert post(CONFIRM, {"code": code, "new_password": "otra-clave-nueva-y-larga"}).status_code == 400


def test_audit_log_never_contains_passwords_or_tokens(make_user, client_for):
    user = make_user("ana")
    client = client_for(user)
    post(LOGIN, {"email": user.email, "password": "incorrecta-xxxxxxxx"})
    events = list(AuditEvent.objects.values_list("action", "target_type"))
    flat = repr(events)
    assert PASSWORD not in flat and client.token not in flat and "incorrecta" not in flat


PASSWORD_CHANGE = "/api/v1/auth/password/"


class TestMyAccount:
    """«Mi cuenta» (SPEC D-06): cambiar el nombre y la contraseña con la sesión abierta."""

    def test_me_reports_open_sessions(self, make_user, client_for):
        user = make_user()
        first = client_for(user)
        client_for(user)
        assert first.get(ME).json()["sessions"] == 2

    def test_change_display_name(self, make_user, client_for):
        user = make_user()
        client = client_for(user)
        r = client.patch(ME, {"display_name": "  Ana María  "}, format="json")
        assert r.status_code == 200 and r.json()["user"]["display_name"] == "Ana María"
        user.refresh_from_db()
        assert user.display_name == "Ana María"
        assert AuditEvent.objects.filter(action="cuenta.nombre_cambiado", actor=user).exists()

    @pytest.mark.parametrize("bad", ["", "   ", "x" * 81])
    def test_display_name_is_validated(self, make_user, client_for, bad):
        r = client_for(make_user()).patch(ME, {"display_name": bad}, format="json")
        assert r.status_code == 400 and "display_name" in r.json()["fields"]

    def test_role_and_email_cannot_be_changed_here(self, make_user, client_for):
        user = make_user()
        client_for(user).patch(ME, {"display_name": "Ana", "role": "revisor", "email": "otra@prueba.test"}, format="json")
        user.refresh_from_db()
        assert user.role == "titular" and user.email == "ana@prueba.test"

    def test_change_password_needs_current_and_keeps_only_this_session(self, make_user, client_for):
        user = make_user()
        here, other = client_for(user), client_for(user)
        wrong = here.post(PASSWORD_CHANGE, {"current_password": "no-es-esta", "new_password": "otra-clave-nueva-y-larga"}, format="json")
        assert wrong.status_code == 400 and "current_password" in wrong.json()["fields"]
        weak = here.post(PASSWORD_CHANGE, {"current_password": PASSWORD, "new_password": "123"}, format="json")
        assert weak.status_code == 400 and "new_password" in weak.json()["fields"]

        ok = here.post(PASSWORD_CHANGE, {"current_password": PASSWORD, "new_password": "otra-clave-nueva-y-larga"}, format="json")
        assert ok.status_code == 200 and "otras sesiones" in ok.json()["detail"]
        assert here.get(ME).status_code == 200  # esta sesión sigue
        assert other.get(ME).status_code == 401  # la otra se ha cerrado
        assert post(LOGIN, {"email": user.email, "password": PASSWORD}).status_code == 401
        assert post(LOGIN, {"email": user.email, "password": "otra-clave-nueva-y-larga"}).status_code == 200
        actions = set(AuditEvent.objects.filter(actor=user).values_list("action", flat=True))
        assert {"contrasena.cambio_rechazado", "contrasena.cambiada"} <= actions

    def test_change_password_requires_session(self):
        assert post(PASSWORD_CHANGE, {"current_password": "x", "new_password": "y"}).status_code == 401

    def test_change_password_is_throttled(self, make_user, client_for, settings):
        client = client_for(make_user())
        codes = [client.post(PASSWORD_CHANGE, {"current_password": "mal", "new_password": "otra-clave-nueva-y-larga"}, format="json").status_code for _ in range(11)]
        assert codes[-1] == 429


RECOVER = "/api/v1/auth/recover/"
RECOVERY_CODE = "/api/v1/auth/recovery-code/"


class TestRecoveryCode:
    """Versión sin correo: código de recuperación al registrarse (se muestra una vez) y recuperación con él."""

    def register(self):
        r = post(REGISTER, {"email": "nueva@prueba.test", "display_name": "Nueva", "password": "clave-de-registro-larga"})
        assert r.status_code == 201
        return {**r.json(), "token": r.cookies[sessions.cookie_name()].value}

    def test_registration_returns_code_once_and_stores_only_hash(self):
        body = self.register()
        code = body["recovery_code"]
        assert len(code.replace("-", "")) == 20
        user = User.objects.get(email="nueva@prueba.test")
        assert user.recovery_code_hash and code not in user.recovery_code_hash and len(user.recovery_code_hash) == 64
        # No vuelve a aparecer en ninguna otra respuesta
        client = APIClient()
        client.cookies[sessions.cookie_name()] = body['token']
        assert "recovery" not in str(client.get(ME).json())

    def test_recover_with_code_rotates_it_and_closes_sessions(self):
        body = self.register()
        code = body["recovery_code"]
        old = APIClient()
        old.cookies[sessions.cookie_name()] = body['token']
        r = post(RECOVER, {"email": "NUEVA@prueba.test", "recovery_code": code.lower().replace("-", " "), "new_password": "otra-clave-nueva-y-larga"})
        assert r.status_code == 200, r.content
        new_code = r.json()["recovery_code"]
        assert new_code != code
        assert old.get(ME).status_code == 401
        assert post(LOGIN, {"email": "nueva@prueba.test", "password": "otra-clave-nueva-y-larga"}).status_code == 200
        # El código usado ya no vale
        assert post(RECOVER, {"email": "nueva@prueba.test", "recovery_code": code, "new_password": "tercera-clave-larga-x"}).status_code == 400
        assert AuditEvent.objects.filter(action="contrasena.recuperada_con_codigo").exists()

    def test_wrong_code_and_unknown_email_give_same_answer(self, make_user):
        self.register()
        a = post(RECOVER, {"email": "nueva@prueba.test", "recovery_code": "AAAAA-AAAAA-AAAAA-AAAAA", "new_password": "otra-clave-nueva-y-larga"})
        b = post(RECOVER, {"email": "nadie@prueba.test", "recovery_code": "AAAAA-AAAAA-AAAAA-AAAAA", "new_password": "otra-clave-nueva-y-larga"})
        assert a.status_code == b.status_code == 400 and a.json() == b.json()
        # Una cuenta sin código (por ejemplo, de la demo) no se puede recuperar con un código vacío
        make_user("demo")
        assert post(RECOVER, {"email": "demo@prueba.test", "recovery_code": "", "new_password": "otra-clave-nueva-y-larga"}).status_code == 400

    def test_weak_new_password_is_rejected_and_code_stays_valid(self):
        code = self.register()["recovery_code"]
        assert post(RECOVER, {"email": "nueva@prueba.test", "recovery_code": code, "new_password": "123"}).status_code == 400
        assert post(RECOVER, {"email": "nueva@prueba.test", "recovery_code": code, "new_password": "otra-clave-nueva-y-larga"}).status_code == 200

    def test_recover_is_throttled(self):
        codes = [post(RECOVER, {"email": "x@prueba.test", "recovery_code": "MAL", "new_password": "otra-clave-nueva-y-larga"}).status_code for _ in range(6)]
        assert codes[-1] == 429  # 5 intentos por minuto y correo (login_email), además del límite por hora

    def test_new_code_from_account_needs_current_password(self, make_user, client_for):
        user = make_user()
        client = client_for(user)
        assert client.post(RECOVERY_CODE, {"current_password": "mal"}, format="json").status_code == 400
        r = client.post(RECOVERY_CODE, {"current_password": PASSWORD}, format="json")
        assert r.status_code == 200
        code = r.json()["recovery_code"]
        user.refresh_from_db()
        from accounts import recovery

        assert recovery.matches(user, code)


class TestModes:
    def test_health_reports_mode(self, client, settings):
        assert client.get("/api/v1/health/").json()["mode"] == "demo"
        settings.LEGADO_MODE = "real"
        assert client.get("/api/v1/health/").json()["mode"] == "real"

    def test_seed_demo_refuses_in_real_mode(self, settings):
        from django.core.management import CommandError, call_command

        settings.LEGADO_MODE = "real"
        with pytest.raises(CommandError, match="versión real"):
            call_command("seed_demo")
        assert not User.objects.exists()


VERIFY = "/api/v1/auth/verify-password/"


class TestUnlock:
    """Bloqueo por inactividad: la app pide la contraseña para seguir; no crea sesiones ni cambia nada."""

    def test_right_and_wrong_password(self, make_user, client_for):
        user = make_user()
        client = client_for(user)
        tokens = user.sessions.count()
        assert client.post(VERIFY, {"password": PASSWORD}, format="json").status_code == 204
        bad = client.post(VERIFY, {"password": "no-es"}, format="json")
        assert bad.status_code == 400 and "password" in bad.json()["fields"]
        assert user.sessions.count() == tokens
        assert AuditEvent.objects.filter(action="sesion.desbloqueo_fallido", actor=user).count() == 1

    def test_requires_session_and_is_throttled(self, make_user, client_for):
        assert post(VERIFY, {"password": PASSWORD}).status_code == 401
        client = client_for(make_user())
        codes = [client.post(VERIFY, {"password": "mal"}, format="json").status_code for _ in range(21)]
        assert codes[-1] == 429
