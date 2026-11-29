"""Sesiones en servidor con cookie HttpOnly (manual «Login y sesiones», SPEC §13.2).

- Token: 32 bytes de `secrets.token_urlsafe` (generador criptográfico). Opaco: no contiene nada.
- En la base de datos solo se guarda SHA-256(token). Basta un hash rápido: el token es aleatorio y largo.
- Caducidad deslizante de 7 días (se renueva si queda menos de la mitad) y absoluta de 30 días desde el login.
- Login con rotación: la sesión anterior del mismo cliente deja de valer. Máximo 10 sesiones por cuenta.
- Toda la gestión de la cookie pasa por aquí (`set_cookie` / `clear_cookie`): `expires` con fecha, nunca `max_age`.
"""

import datetime as dt
import hashlib
import secrets

from django.conf import settings
from django.db import transaction
from django.utils import timezone

SESSION_TTL = dt.timedelta(days=7)
SESSION_ABSOLUTE = dt.timedelta(days=30)
MAX_SESSIONS = 10


def cookie_name() -> str:
    """`session` en desarrollo; `__Host-session` (obliga a Secure, Path=/ y sin Domain) fuera de desarrollo."""
    return "session" if settings.DEBUG else "__Host-session"


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def read_token(request) -> str | None:
    """Lee la cookie de sesión (acepta los dos nombres por si cambia el entorno)."""
    cookies = getattr(request, "COOKIES", {}) or {}
    return cookies.get(cookie_name()) or cookies.get("session") or cookies.get("__Host-session") or None


def create_session(user, user_agent: str = "", previous_token: str | None = None):
    """Crea una sesión nueva y devuelve (token, sesión). Invalida la anterior del mismo cliente (rotación) y
    recorta a MAX_SESSIONS las de la cuenta, empezando por las más antiguas."""
    from .models import Session

    now = timezone.now()
    token = generate_token()
    with transaction.atomic():
        if previous_token:
            Session.objects.filter(id=hash_token(previous_token)).delete()
        session = Session.objects.create(
            id=hash_token(token), user=user, created_at=now, expires_at=now + SESSION_TTL, user_agent=(user_agent or "")[:200]
        )
        extra = list(Session.objects.filter(user=user).order_by("-created_at").values_list("id", flat=True)[MAX_SESSIONS:])
        if extra:
            Session.objects.filter(id__in=extra).delete()
    return token, session


def validate_token(token: str):
    """Devuelve (sesión, renovada) o None. Borra la sesión si ha caducado (deslizante o absoluta)."""
    from .models import Session

    if not token:
        return None
    session = Session.objects.select_related("user").filter(id=hash_token(token)).first()
    if session is None:
        return None
    now = timezone.now()
    if now >= session.expires_at or now >= session.created_at + SESSION_ABSOLUTE or not session.user.is_active:
        session.delete()
        return None
    renewed = False
    if session.expires_at - now < SESSION_TTL / 2:
        session.expires_at = min(now + SESSION_TTL, session.created_at + SESSION_ABSOLUTE)
        session.save(update_fields=["expires_at"])
        renewed = True
    return session, renewed


def invalidate(token: str | None) -> None:
    from .models import Session

    if token:
        Session.objects.filter(id=hash_token(token)).delete()


def invalidate_all(user, except_session=None) -> int:
    """Cierra todas las sesiones de la cuenta (menos `except_session`, si se indica). Devuelve cuántas."""
    qs = user.sessions.all()
    if except_session is not None:
        qs = qs.exclude(id=except_session.id)
    closed, _ = qs.delete()
    return closed


def set_cookie(response, token: str, expires_at) -> None:
    response.set_cookie(
        cookie_name(),
        token,
        expires=expires_at,
        path="/",
        secure=not settings.DEBUG,
        httponly=True,
        samesite="Lax",
    )


def clear_cookie(response) -> None:
    response.delete_cookie(cookie_name(), path="/", samesite="Lax")
