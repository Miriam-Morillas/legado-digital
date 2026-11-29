"""Documentos privados del titular (M10). Los bytes se guardan cifrados fuera de rutas públicas.

En claro quedan solo los metadatos necesarios para listar y aplicar permisos: título, descripción, nombre original,
tipo, tamaño, fechas y el identificador de la clave. El contenido nunca se guarda en PostgreSQL.
"""

import uuid
from pathlib import Path

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.audit import AuditFieldsMixin


class Document(AuditFieldsMixin, models.Model):
    class Kind(models.TextChoices):
        PDF = "pdf", "PDF"
        PNG = "png", "PNG"
        JPG = "jpg", "JPG"
        TXT = "txt", "TXT"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="documents")
    title = models.CharField("título", max_length=120)
    description = models.TextField("descripción", max_length=1000, blank=True)
    original_name = models.CharField("nombre del archivo", max_length=120)
    kind = models.CharField(max_length=4, choices=Kind.choices)
    size = models.PositiveIntegerField()
    version = models.PositiveSmallIntegerField(default=1)
    storage_name = models.CharField(max_length=40, unique=True, default="", editable=False)
    key_id = models.CharField(max_length=32, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=Q(kind__in=["pdf", "png", "jpg", "txt"]), name="documents_kind_valid"),
            models.CheckConstraint(condition=~Q(title=""), name="documents_title_not_empty"),
        ]

    @staticmethod
    def new_storage_name() -> str:
        return f"{uuid.uuid4().hex}.ld"

    @property
    def path(self) -> Path:
        # Nombre aleatorio: no revela título ni propietario y no depende de datos del cliente.
        return Path(settings.LEGADO_DOCUMENTS_DIR) / self.storage_name

    def __str__(self) -> str:
        return self.title
