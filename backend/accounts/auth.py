"""Autenticación por token de knox con caducidad máxima estricta.

Knox, al llegar a AUTO_REFRESH_MAX_TTL, deja de renovar el token pero no lo invalida: seguiría valiendo hasta su
caducidad actual (hasta TOKEN_TTL más). Aquí se rechaza y se borra en cuanto supera la edad máxima.
"""

from django.utils import timezone
from knox.auth import TokenAuthentication as KnoxTokenAuthentication
from knox.settings import knox_settings
from rest_framework import exceptions


class TokenAuthentication(KnoxTokenAuthentication):
    def validate_user(self, auth_token):
        max_ttl = knox_settings.AUTO_REFRESH_MAX_TTL
        if max_ttl is not None and auth_token.created + max_ttl <= timezone.now():
            auth_token.delete()
            raise exceptions.AuthenticationFailed("La sesión ha caducado. Inicia sesión de nuevo.")
        return super().validate_user(auth_token)
