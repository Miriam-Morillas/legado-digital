"""Paquetes por destinatario (M11, SPEC T-05).

Un paquete es lo que el titular prepara para una persona de confianza: un título, un mensaje (cifrado) y una
selección explícita de documentos y elementos de «Mi legado». Prepararlo **no** da acceso a nadie: el destinatario
solo podrá verlo tras una entrega aprobada (M14). Lo que está en un paquete no se puede borrar sin quitarlo antes
(on_delete=PROTECT), para no dejar referencias rotas ni cambiar en silencio lo que se entregaría.
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.audit import AuditFieldsMixin

from documents.models import Document
from inventory.models import InventoryItem
from people.models import TrustedPerson


class Package(AuditFieldsMixin, models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="packages")
    recipient = models.ForeignKey(
        TrustedPerson, null=True, blank=True, on_delete=models.SET_NULL, related_name="packages"
    )
    title = models.CharField("título", max_length=120)
    # Mensaje cifrado (formato LDE1, documents/crypto.py). Nunca se guarda en claro.
    message_blob = models.BinaryField(default=b"", blank=True, editable=False)
    message_version = models.PositiveIntegerField(default=0, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["title", "id"]
        constraints = [models.CheckConstraint(condition=~Q(title=""), name="packages_title_not_empty")]

    def __str__(self) -> str:
        return self.title


class PackageItem(models.Model):
    """Exactamente un documento o un elemento del inventario."""

    package = models.ForeignKey(Package, on_delete=models.CASCADE, related_name="items")
    document = models.ForeignKey(Document, null=True, blank=True, on_delete=models.PROTECT, related_name="package_items")
    inventory_item = models.ForeignKey(
        InventoryItem, null=True, blank=True, on_delete=models.PROTECT, related_name="package_items"
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(document__isnull=False) & Q(inventory_item__isnull=True))
                | (Q(document__isnull=True) & Q(inventory_item__isnull=False)),
                name="packages_item_exactly_one",
            ),
            models.UniqueConstraint(fields=["package", "document"], name="packages_item_unique_document"),
            models.UniqueConstraint(fields=["package", "inventory_item"], name="packages_item_unique_inventory"),
        ]


class PackageSecret(models.Model):
    """Nota secreta de un solo uso del paquete (opcional). Cifrada; ni el titular puede volver a leerla.

    Tras la entrega se copia a la concesión del destinatario (continuity.GrantSecret), que la puede ver una sola vez
    durante 1 día desde que abre el paquete; al verla o al caducar, el servidor la borra.
    """

    package = models.OneToOneField(Package, on_delete=models.CASCADE, related_name="secret")
    label = models.CharField("título de la nota", max_length=80)
    blob = models.BinaryField()
    version = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)
