"""Comprobaciones de actividad, avisos, revisión y entrega de prueba (M12-M14, SPEC §7).

Reglas que imponen el modelo y las vistas:
- La inactividad solo lleva un caso hasta «revisión pendiente». Nunca aprueba ni entrega.
- Solo una revisora autorizada (rol revisor, distinta del titular y de los destinatarios) aprueba, con evidencia ficticia.
- «Estoy bien» antes de la entrega cancela el caso y anula su aprobación.
- La entrega crea concesiones con la selección fijada (SPEC T-05): añadir cosas al paquete después no las amplía.
- El destinatario solo abre su concesión con su cuenta y un código de entrega de un solo uso (SPEC §11 bis, opción 2).
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from documents.models import Document

OPEN_STATES = ["confirmacion_pendiente", "avisos", "revision_pendiente", "revision_en_curso", "aprobacion_prueba"]


class DemoClock(models.Model):
    """Desplazamiento del reloj de demostración. Una sola fila (pk=1). Sin efecto si DEMO_MODE=false."""

    offset_seconds = models.BigIntegerField(default=0)


class CheckinPlan(models.Model):
    """Ritmo de comprobaciones del titular. Intervalos en días (cortos en la demo)."""

    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="checkin_plan")
    interval_days = models.PositiveSmallIntegerField(default=30)
    last_confirmed_at = models.DateTimeField()
    next_check_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(interval_days__gte=1) & Q(interval_days__lte=365), name="continuity_interval_range"),
        ]


class ContinuityCase(models.Model):
    class State(models.TextChoices):
        CONFIRMACION_PENDIENTE = "confirmacion_pendiente", "Confirmación pendiente"
        AVISOS = "avisos", "Avisos enviados"
        REVISION_PENDIENTE = "revision_pendiente", "Revisión pendiente"
        REVISION_EN_CURSO = "revision_en_curso", "Revisión en curso"
        APROBACION_PRUEBA = "aprobacion_prueba", "Aprobación de prueba"
        ENTREGADO = "entregado", "Entrega de prueba hecha"
        CANCELADO = "cancelado", "Cancelado (el titular confirmó actividad)"
        RECHAZADO = "rechazado", "Rechazado por la revisión"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="continuity_cases")
    state = models.CharField(max_length=30, choices=State.choices, default=State.CONFIRMACION_PENDIENTE)
    opened_at = models.DateTimeField()
    state_changed_at = models.DateTimeField()
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviewed_cases"
    )
    evidence = models.TextField(blank=True)  # ficticia, rotulada como simulación
    approved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-opened_at", "-id"]
        constraints = [
            # Un solo caso abierto por titular (SPEC §6).
            models.UniqueConstraint(fields=["owner"], condition=Q(state__in=OPEN_STATES), name="continuity_one_open_case"),
            models.CheckConstraint(
                condition=Q(state__in=[s for s in OPEN_STATES] + ["entregado", "cancelado", "rechazado"]),
                name="continuity_state_valid",
            ),
            # Aprobación y entrega exigen revisora y evidencia (la inactividad no puede llegar aquí sola).
            models.CheckConstraint(
                condition=~Q(state__in=["aprobacion_prueba", "entregado"])
                | (Q(reviewer__isnull=False) & Q(approved_at__isnull=False) & ~Q(evidence="")),
                name="continuity_approval_needs_reviewer",
            ),
        ]

    @property
    def is_open(self) -> bool:
        return self.state in OPEN_STATES


class Notice(models.Model):
    """Aviso simulado al titular. Único por (caso, tipo, secuencia): repetir el planificador no lo duplica."""

    case = models.ForeignKey(ContinuityCase, on_delete=models.CASCADE, related_name="notices")
    kind = models.CharField(max_length=20)  # recordatorio | aviso
    seq = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField()

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [models.UniqueConstraint(fields=["case", "kind", "seq"], name="continuity_notice_unique")]


class Grant(models.Model):
    """Concesión de prueba: lo que un destinatario puede ver tras la entrega. Contenido fijado al entregar."""

    case = models.ForeignKey(ContinuityCase, on_delete=models.PROTECT, related_name="grants")
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="grants_given")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="grants_received")
    person = models.ForeignKey("people.TrustedPerson", null=True, on_delete=models.SET_NULL, related_name="grants")
    title = models.CharField(max_length=120)
    message_blob = models.BinaryField(default=b"", blank=True)  # copia cifrada con datos asociados de la concesión
    created_at = models.DateTimeField()
    unlocked_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.UniqueConstraint(fields=["case", "person"], name="continuity_grant_unique_per_case_person")]


class GrantItem(models.Model):
    """Elemento fijado: un documento (que ya no se podrá borrar) o una copia de unas instrucciones."""

    grant = models.ForeignKey(Grant, on_delete=models.CASCADE, related_name="items")
    document = models.ForeignKey(Document, null=True, blank=True, on_delete=models.PROTECT, related_name="grant_items")
    document_version = models.PositiveSmallIntegerField(null=True, blank=True)
    name = models.CharField(max_length=120)
    category_label = models.CharField(max_length=60, blank=True)
    action_label = models.CharField(max_length=60, blank=True)
    instructions = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["grant", "document"], condition=Q(document__isnull=False), name="continuity_grantitem_unique_doc"),
        ]


class DeliveryCode(models.Model):
    """Código de entrega (SPEC §11 bis): de un solo uso, caduca, solo se guarda su hash."""

    grant = models.OneToOneField(Grant, on_delete=models.CASCADE, related_name="delivery_code")
    code_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)


class GrantSecret(models.Model):
    """Nota de un solo uso entregada. Caduca 1 día después de abrir el paquete y se borra al verla (blob vacío)."""

    grant = models.OneToOneField(Grant, on_delete=models.CASCADE, related_name="secret")
    label = models.CharField(max_length=80)
    blob = models.BinaryField(default=b"", blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)  # se fija al abrir el paquete con el código
    viewed_at = models.DateTimeField(null=True, blank=True)
    destroyed_at = models.DateTimeField(null=True, blank=True)

    @property
    def state(self) -> str:
        if self.viewed_at:
            return "vista"
        if self.destroyed_at:
            return "caducada"
        return "disponible"
