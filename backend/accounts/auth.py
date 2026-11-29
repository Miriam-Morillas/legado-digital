"""Autenticación por cookie de sesión (manual «Login y sesiones», SPEC §13.2).

Lee la cookie, valida la sesión (caducidad deslizante y absoluta) y deja `request.user` y `request.auth` (la
sesión). No bloquea nada por sí sola: la denegación la pone `IsAuthenticated` por defecto. Si la sesión se ha
renovado, el middleware `SessionCookieMiddleware` reenvía la cookie con la fecha nueva.
"""

from rest_framework import authentication

from core import audit

from . import sessions


class SessionCookieAuthentication(authentication.BaseAuthentication):
    def authenticate(self, request):
        token = sessions.read_token(request)
        if not token:
            return None
        result = sessions.validate_token(token)
        raw = getattr(request, "_request", request)
        if result is None:
            raw._legado_clear_cookie = True  # cookie de una sesión que ya no existe: se borra al responder
            return None
        session, renewed = result
        if renewed:
            raw._legado_renewed = (token, session.expires_at)
        audit.set_current_user(session.user)  # para created_by / updated_by; el middleware lo limpia
        return session.user, session

    def authenticate_header(self, request):
        # Hace que DRF responda 401 (no 403) cuando falta la sesión.
        return 'Session realm="api"'
