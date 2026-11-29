"""Tests de seguridad del manual «Login y sesiones» (sección 15), adaptados a Legado Digital (SPEC §13.2).

Escritos ANTES de implementar las sesiones con cookie. No se modifican ni se borran sin permiso explícito:
si fallan, se arregla el código, no el test (CLAUDE.md, reglas de autenticación).
"""

import datetime as dt
import hashlib
import re

import pytest
from django.urls import get_resolver
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Session, User
from conftest import PASSWORD

LOGIN = "/api/v1/auth/login/"
ME = "/api/v1/auth/me/"
PUBLIC_ROUTES = {
    "GET /api/v1/health/",
    "POST /api/v1/auth/register/",
    "POST /api/v1/auth/login/",
    "POST /api/v1/auth/login/mfa/",
    "POST /api/v1/auth/login/mfa/recovery/",
    "POST /api/v1/auth/recover/",
    "POST /api/v1/auth/password-reset/",
    "POST /api/v1/auth/password-reset/confirm/",
}
SESSION_COOKIE = re.compile(r"^(__Host-)?session$")


def session_cookie(response):
    for name, morsel in response.cookies.items():
        if SESSION_COOKIE.match(name):
            return morsel
    return None


def login(client=None, email="ana@prueba.test", password=PASSWORD):
    client = client or APIClient()
    return client, client.post(LOGIN, {"email": email, "password": password}, format="json")


@pytest.fixture
def ana(make_user):
    return make_user("ana")


# 1 · Almacenamiento de contraseñas
def test_password_hash_is_argon2_and_does_not_contain_the_password(ana):
    ana.refresh_from_db()
    assert ana.password.startswith("argon2$argon2id$")
    assert PASSWORD not in ana.password


# 2 · Atributos de la cookie
def test_login_sets_a_safe_cookie(ana):
    _, r = login()
    assert r.status_code == 200
    c = session_cookie(r)
    assert c is not None, "el login debe poner la cookie de sesión"
    assert c["httponly"] is True
    assert c["samesite"].lower() == "lax"
    assert c["path"] == "/"
    assert not c["domain"]
    expires = dt.datetime.strptime(c["expires"], "%a, %d %b %Y %H:%M:%S GMT").replace(tzinfo=dt.timezone.utc)
    assert dt.timedelta(days=6, hours=23) < expires - timezone.now() <= dt.timedelta(days=7, minutes=1)


# Propio · el token nunca viaja en el cuerpo
def test_token_never_in_the_response_body(ana, make_user):
    _, r = login()
    token = session_cookie(r).value
    assert token not in r.content.decode()
    assert set(r.json()) == {"user"}
    reg = APIClient().post(
        "/api/v1/auth/register/",
        {"email": "nueva@prueba.test", "display_name": "Nueva", "password": "una-clave-nueva-larga"},
        format="json",
    )
    assert reg.status_code == 201
    assert session_cookie(reg).value not in reg.content.decode()
    assert "token" not in reg.json()


# 3 · Hash del token
def test_only_the_sha256_of_the_token_is_stored(ana):
    _, r = login()
    token = session_cookie(r).value
    ids = set(Session.objects.values_list("id", flat=True))
    assert hashlib.sha256(token.encode()).hexdigest() in ids
    assert token not in ids
    assert len(token) >= 43  # 32 bytes en base64url


# 4 · Enumeración
def test_unknown_email_and_wrong_password_look_the_same(ana):
    _, a = login(email="nadie@prueba.test", password="lo-que-sea-123456")
    _, b = login(password="no-es-la-buena-123")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()
    assert session_cookie(a) is None and session_cookie(b) is None


# 5 · Logout real
def test_logout_invalidates_the_session_on_the_server(ana):
    client, r = login()
    token = session_cookie(r).value
    out = client.post("/api/v1/auth/logout/", {}, format="json")
    assert out.status_code == 204
    assert session_cookie(out).value == ""  # la cookie se borra en la app
    reuse = APIClient()
    reuse.cookies["session"] = token
    assert reuse.get(ME).status_code == 401


# 6 · Caducidad
def test_expired_session_gets_401_and_is_deleted(ana):
    client, _ = login()
    Session.objects.update(expires_at=timezone.now() - dt.timedelta(seconds=1))
    assert client.get(ME).status_code == 401
    assert not Session.objects.exists()


# Propio · caducidad absoluta de 30 días aunque se use
def test_absolute_limit_of_30_days(ana):
    client, _ = login()
    Session.objects.update(created_at=timezone.now() - dt.timedelta(days=30, minutes=1))
    assert client.get(ME).status_code == 401
    assert not Session.objects.exists()


# Propio · renovación deslizante
def test_sliding_renewal_when_less_than_half_remains(ana):
    client, _ = login()
    Session.objects.update(expires_at=timezone.now() + dt.timedelta(days=2))
    r = client.get(ME)
    assert r.status_code == 200
    s = Session.objects.get()
    assert s.expires_at - timezone.now() > dt.timedelta(days=6)
    assert session_cookie(r) is not None  # la cookie se actualiza con la nueva fecha


# 7 · Fijación de sesión
def test_login_rotates_the_session(ana):
    client, first = login()
    old = session_cookie(first).value
    _, second = login(client)
    new = session_cookie(second).value
    assert new != old
    reuse = APIClient()
    reuse.cookies["session"] = old
    assert reuse.get(ME).status_code == 401


# 8 · Denegar por defecto
def test_every_non_public_route_requires_a_session(db):
    def walk(patterns, prefix=""):
        for p in patterns:
            if hasattr(p, "url_patterns"):
                yield from walk(p.url_patterns, prefix + str(p.pattern))
            else:
                yield prefix + str(p.pattern), p.callback

    anon = APIClient()
    checked = 0
    for route, callback in walk(get_resolver().url_patterns):
        cls = getattr(callback, "cls", None)
        if cls is None:
            continue
        path = "/" + re.sub(r"<int:[a-z_]+>", "1", route)
        for method in ("get", "post", "patch", "delete"):
            if not hasattr(cls, method) or method not in getattr(cls, "http_method_names", []):
                continue
            key = f"{method.upper()} {path}"
            if key in PUBLIC_ROUTES:
                continue
            r = getattr(anon, method)(path, {}, format="json") if method != "get" else anon.get(path)
            assert r.status_code == 401, f"{key} responde {r.status_code} sin sesión"
            checked += 1
    assert checked > 50


# 9 · IDOR
def test_ana_cannot_touch_a_resource_of_luis(make_user, client_for):
    ana, luis = make_user("ana"), make_user("luis")
    item = client_for(luis).post("/api/v1/inventory/", {"name": "Banco de Luis", "category": "finanzas"}, format="json").json()
    c = client_for(ana)
    assert c.get(f"/api/v1/inventory/{item['id']}/").status_code == 404
    assert c.patch(f"/api/v1/inventory/{item['id']}/", {"name": "x"}, format="json").status_code == 404
    assert c.delete(f"/api/v1/inventory/{item['id']}/").status_code == 404


# 10 · Fugas de datos
def test_me_returns_exactly_the_public_user(ana):
    client, _ = login()
    body = client.get(ME).json()
    assert set(body["user"]) == {"id", "email", "display_name", "role"}
    assert "password" not in str(body)


# 11 · Fuerza bruta
def test_too_many_logins_get_429(ana):
    codes = [login(password=f"incorrecta-{i}-larga")[1].status_code for i in range(7)]
    assert 429 in codes


# 12 · Recuperación de un solo uso
def test_recovery_code_works_once(ana):
    from accounts import recovery

    code = recovery.issue(ana)
    body = {"email": ana.email, "recovery_code": code, "new_password": "una-clave-recuperada-larga"}
    assert APIClient().post("/api/v1/auth/recover/", body, format="json").status_code == 200
    again = APIClient().post("/api/v1/auth/recover/", {**body, "new_password": "otra-clave-distinta-larga"}, format="json")
    assert again.status_code == 400


# 13 · Compromiso de cuenta
def test_changing_the_password_closes_the_other_sessions(ana):
    other, _ = login()
    current, _ = login()
    r = current.post("/api/v1/auth/password/", {"current_password": PASSWORD, "new_password": "una-clave-nueva-y-larga"}, format="json")
    assert r.status_code == 200
    assert other.get(ME).status_code == 401
    assert current.get(ME).status_code == 200


# 14 · CSRF
def test_post_with_a_foreign_origin_is_rejected(ana):
    client, _ = login()
    r = client.post("/api/v1/inventory/", {"name": "Correo"}, format="json", HTTP_ORIGIN="https://malo.example")
    assert r.status_code == 403
    assert not User.objects.get(pk=ana.pk).inventory_items.exists() if hasattr(User, "inventory_items") else True
    # Sin cabecera Origin (la app de escritorio no la envía) sí se acepta
    ok = client.post("/api/v1/inventory/", {"name": "Correo", "category": "correo"}, format="json")
    assert ok.status_code == 201
