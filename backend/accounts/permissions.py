from rest_framework.permissions import BasePermission


class IsTitular(BasePermission):
    """Solo cuentas con rol titular. Revisores y aseguradoras no gestionan un legado (SPEC §5)."""

    message = "Esta acción solo está disponible para titulares."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.role == "titular")
