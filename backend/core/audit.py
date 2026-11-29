"""Quién crea y quién modifica cada fila del legado (campos de auditoría, CLAUDE.md «Base de datos»).

La autenticación guarda la cuenta de la petición en una variable de contexto y `AuditFieldsMixin` la copia en
`created_by` / `updated_by` al guardar. Fuera de una petición (planificador, `seed_demo`) quedan vacíos: lo hizo el
sistema. Cada cambio queda además en `core_auditevent`, sin contenido.
"""

from contextvars import ContextVar

from django.conf import settings
from django.db import models

_current_user: ContextVar = ContextVar("legado_current_user", default=None)


def set_current_user(user):
    return _current_user.set(user)


def reset_current_user(token) -> None:
    _current_user.reset(token)


def current_user():
    user = _current_user.get()
    return user if user is not None and getattr(user, "is_authenticated", False) else None


class AuditFieldsMixin(models.Model):
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, editable=False, on_delete=models.SET_NULL, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, editable=False, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        user = current_user()
        if user is not None:
            if self._state.adding and self.created_by_id is None:
                self.created_by = user
            self.updated_by = user
            update_fields = kwargs.get("update_fields")
            if update_fields is not None:
                kwargs["update_fields"] = {*update_fields, "updated_by"}
        super().save(*args, **kwargs)
