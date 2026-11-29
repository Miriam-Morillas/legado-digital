"""Repositorio de cuentas (capa de datos, SPEC §13.1): las consultas de usuarios y solicitudes de recuperación.

Las sesiones tienen su propio módulo (`accounts/sessions.py`), que solo consulta `accounts_session` por el hash
del token. Aquí, las búsquedas de cuentas que hacen las vistas de login, recuperación y MFA.
"""

from .models import MfaRecoveryRequest, User


def user_by_email(email: str) -> User | None:
    """Cualquier cuenta con ese correo (para anotar un intento fallido en su historial)."""
    return User.objects.filter(email=email).first()


def active_user_by_email(email: str) -> User | None:
    return User.objects.filter(email=email, is_active=True).first()


def lock_user(pk: int) -> User:
    """La cuenta bloqueada para escribir dentro de una transacción (dos peticiones a la vez no usan el mismo código)."""
    return User.objects.select_for_update().get(pk=pk)


def pending_mfa_recoveries(exclude_user):
    """Solicitudes de recuperación asistida pendientes, salvo las de quien revisa (nadie se aprueba a sí mismo)."""
    return (
        MfaRecoveryRequest.objects.filter(state=MfaRecoveryRequest.State.PENDIENTE)
        .exclude(user=exclude_user)
        .select_related("user")
    )
