"""Límites de intentos (SECURITY §3, fuerza bruta). Se cuentan por dirección IP y, en el acceso, también por correo."""

from rest_framework.throttling import ScopedRateThrottle, SimpleRateThrottle

from .models import normalize_email


class IPScopedThrottle(ScopedRateThrottle):
    """Igual que ScopedRateThrottle; cuenta todos los intentos, también los de usuarios autenticados."""

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginEmailThrottle(SimpleRateThrottle):
    """Frena los intentos contra una misma cuenta aunque lleguen desde direcciones distintas."""

    scope = "login_email"

    def get_cache_key(self, request, view):
        email = normalize_email(str(request.data.get("email", ""))) if hasattr(request, "data") else ""
        if not email:
            return None
        return self.cache_format % {"scope": self.scope, "ident": email}


class MfaUserThrottle(SimpleRateThrottle):
    """Segundo paso del acceso: frena los intentos contra una misma cuenta (el reto identifica a quién)."""

    scope = "mfa_user"

    def get_cache_key(self, request, view):
        from . import mfa

        user = mfa.user_for_challenge(str(request.data.get("challenge", ""))) if hasattr(request, "data") else None
        if user is None:
            return None
        return self.cache_format % {"scope": self.scope, "ident": user.pk}
