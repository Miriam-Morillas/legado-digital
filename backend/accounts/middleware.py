"""Middleware de la API (manual «Login y sesiones», secciones 10 y 11).

1. CSRF: una petición que cambia datos (POST, PUT, PATCH, DELETE) con una cabecera `Origin` que no está en la
   lista blanca `API_ALLOWED_ORIGINS` se rechaza con 403. La lista está vacía: la API solo la usa la app de
   escritorio, cuyo proceso principal no envía `Origin`. Junto con `SameSite=Lax` y aceptar solo JSON, cubre CSRF.
2. Auditoría: la cuenta autenticada solo vale durante su petición (`core.audit`).
3. Cookie de sesión: si la autenticación la ha renovado, se reenvía con la fecha nueva; si era de una sesión que ya
   no existe, se borra.
"""

from django.conf import settings
from django.http import JsonResponse

from core import audit

from . import sessions

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


class SessionCookieMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith("/api/") and request.method in UNSAFE:
            origin = request.headers.get("Origin")
            if origin is not None and origin not in getattr(settings, "API_ALLOWED_ORIGINS", []):
                return JsonResponse({"error": "No tienes permiso para esta acción.", "code": "origin_not_allowed"}, status=403)
        context = audit.set_current_user(None)
        try:
            response = self.get_response(request)
        finally:
            audit.reset_current_user(context)  # la cuenta de esta petición no pasa a la siguiente del mismo hilo
        renewed = getattr(request, "_legado_renewed", None)
        if renewed and not getattr(response, "_legado_cookie_set", False):
            token, expires_at = renewed
            sessions.set_cookie(response, token, expires_at)
        elif getattr(request, "_legado_clear_cookie", False) and not getattr(response, "_legado_cookie_set", False):
            sessions.clear_cookie(response)
        return response
