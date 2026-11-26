"""Registro de actividad (auditoría) sin contenido privado (SPEC §7, regla 10)."""

from django.conf import settings
from django.db import models


class AuditEvent(models.Model):
    """Qué pasó, quién lo hizo, en el historial de quién aparece y sobre qué objeto.

    Nunca guarda textos, documentos, contraseñas, códigos ni tokens.
    `owner` es la cuenta en cuyo historial («Actividad») aparece. Suele coincidir con `actor`; no coincide,
    por ejemplo, cuando otra persona acepta tu invitación.
    """

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_events"
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="timeline_events"
    )
    action = models.CharField(max_length=60)
    target_type = models.CharField(max_length=40, blank=True)
    target_id = models.BigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["actor", "-created_at"]), models.Index(fields=["owner", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.created_at:%Y-%m-%d %H:%M} {self.action}"


def record(action: str, actor=None, target=None, owner=None) -> AuditEvent:
    """Anota un evento. `target` es un objeto del modelo; solo se guardan su tipo y su id."""
    actor = actor if getattr(actor, "pk", None) else None
    return AuditEvent.objects.create(
        actor=actor,
        owner=owner if getattr(owner, "pk", None) else actor,
        action=action,
        target_type=target._meta.model_name if target is not None else "",
        target_id=target.pk if target is not None else None,
    )
