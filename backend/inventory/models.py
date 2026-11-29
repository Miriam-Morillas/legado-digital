"""Inventario digital del titular (M08). Una sola acción prevista por elemento (SPEC T-06)."""

from django.conf import settings
from django.core.validators import URLValidator
from django.db import models
from django.db.models import Q

from core.audit import AuditFieldsMixin


class Category(models.TextChoices):
    REDES_SOCIALES = "redes_sociales", "Redes sociales"
    CORREO = "correo", "Correo electrónico"
    SUSCRIPCIONES = "suscripciones", "Suscripciones"
    FOTOGRAFIAS = "fotografias", "Fotografías y vídeos"
    DOCUMENTOS = "documentos", "Documentos en línea"
    FINANZAS = "finanzas", "Banca y finanzas"
    OTROS = "otros", "Otros servicios"


class PlannedAction(models.TextChoices):
    SIN_DECIDIR = "sin_decidir", "Sin decidir"
    CONSERVAR = "conservar", "Conservar"
    SOLICITAR_CIERRE = "solicitar_cierre", "Solicitar el cierre"
    MANTENER_SIN_COMPARTIR = "mantener_sin_compartir", "Mantener sin compartir"


class InventoryItem(AuditFieldsMixin, models.Model):
    """Cuenta, servicio u otro elemento digital. Son instrucciones del plan: no ejecutan nada en servicios externos."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="inventory_items")
    name = models.CharField("nombre", max_length=120)
    category = models.CharField("categoría", max_length=30, choices=Category.choices)
    service_url = models.URLField(
        "dirección del servicio", max_length=500, blank=True, validators=[URLValidator(schemes=["http", "https"])]
    )
    instructions = models.TextField("instrucciones", max_length=5000, blank=True)
    action = models.CharField(
        "acción prevista", max_length=30, choices=PlannedAction.choices, default=PlannedAction.SIN_DECIDIR
    )
    responsible = models.CharField("responsable previsto", max_length=120, blank=True)
    access_hint = models.CharField("dónde está el acceso", max_length=300, blank=True)
    last_reviewed_on = models.DateField("última revisión", null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        indexes = [models.Index(fields=["owner", "category"]), models.Index(fields=["owner", "action"])]
        constraints = [
            models.CheckConstraint(condition=Q(category__in=Category.values), name="inventory_item_category_valid"),
            models.CheckConstraint(condition=Q(action__in=PlannedAction.values), name="inventory_item_action_valid"),
            models.CheckConstraint(condition=~Q(name=""), name="inventory_item_name_not_empty"),
        ]

    def __str__(self) -> str:
        return self.name
