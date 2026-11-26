"""Modalidades de acceso (M15) y privacidad frente a aseguradoras (M16), SPEC §8.

- Particular: contratación directa; pagos y renovaciones **simulados** (nunca se cobra nada).
- Aseguradora: el servicio va incluido en una póliza de una aseguradora **ficticia**. La aseguradora crea una
  referencia con un código de activación; el titular lo escribe en la app para asociarse.
- La aseguradora solo ve referencia, estado y fechas de los servicios de **su** organización. No tiene ningún
  permiso sobre inventarios, documentos, paquetes, mensajes, claves, exportaciones ni aprobaciones.
- Un impago (simulado) no borra datos: el estado pasa a «pago pendiente» y todo se conserva (M18).
"""

from django.conf import settings
from django.db import models
from django.db.models import Q


class Organization(models.Model):
    name = models.CharField(max_length=120, unique=True)

    def __str__(self) -> str:
        return self.name


class InsurerMember(models.Model):
    """Representante de una aseguradora ficticia (cuenta con rol «aseguradora»)."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="insurer_membership")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="members")


class ServiceContract(models.Model):
    class Modality(models.TextChoices):
        PARTICULAR = "particular", "Particular (contratación directa)"
        ASEGURADORA = "aseguradora", "Incluido en una póliza de aseguradora"

    class Status(models.TextChoices):
        PRUEBA = "prueba", "Periodo de prueba"
        ACTIVO = "activo", "Activo"
        PAGO_PENDIENTE = "pago_pendiente", "Pago pendiente (no se borra nada)"

    holder = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="service_contract")
    modality = models.CharField(max_length=20, choices=Modality.choices, default=Modality.PARTICULAR)
    organization = models.ForeignKey(Organization, null=True, blank=True, on_delete=models.PROTECT, related_name="contracts")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PRUEBA)
    activated_at = models.DateTimeField(null=True, blank=True)
    paid_until = models.DateTimeField(null=True, blank=True)  # solo particular; pago simulado
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(modality="aseguradora") & Q(organization__isnull=False))
                | (Q(modality="particular") & Q(organization__isnull=True)),
                name="contracts_modality_matches_organization",
            ),
            models.CheckConstraint(condition=Q(status__in=["prueba", "activo", "pago_pendiente"]), name="contracts_status_valid"),
        ]


class Policy(models.Model):
    """Referencia de póliza creada por la aseguradora. El código de activación solo se guarda como hash."""

    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="policies")
    reference = models.CharField(max_length=40)
    code_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField()
    contract = models.OneToOneField(ServiceContract, null=True, blank=True, on_delete=models.SET_NULL, related_name="policy")

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.UniqueConstraint(fields=["organization", "reference"], name="contracts_policy_reference_unique")]
