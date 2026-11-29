"""Personas de confianza e invitaciones (M09, SPEC §5).

Ser persona de confianza (invitación aceptada) **no** da acceso al legado. Recibir un paquete es otro permiso
(`can_receive`) que solo tendrá efecto tras una entrega aprobada (M11-M14). El vínculo con una cuenta exige
el código de la invitación **y** que la cuenta tenga el mismo correo: escribir un correo no basta.
"""

import hashlib
import secrets

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from core.audit import AuditFieldsMixin

# Sin caracteres que se confunden (0/O, 1/I/L): el código se copia a mano.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 12


def new_code() -> str:
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    return "-".join(raw[i : i + 4] for i in range(0, CODE_LENGTH, 4))


def normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def hash_code(code: str) -> str:
    """Solo se guarda el hash. El código tiene unos 59 bits aleatorios y caduca; SHA-256 basta (no es una contraseña)."""
    return hashlib.sha256(("legado-invitacion:" + normalize_code(code)).encode()).hexdigest()


class TrustedPerson(AuditFieldsMixin, models.Model):
    class Status(models.TextChoices):
        SIN_INVITAR = "sin_invitar", "Sin invitar"
        INVITADA = "invitada", "Invitación enviada"
        ACEPTADA = "aceptada", "Ha aceptado"
        RECHAZADA = "rechazada", "Ha rechazado"
        REVOCADA = "revocada", "Revocada"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="trusted_people")
    name = models.CharField("nombre", max_length=120)
    email = models.EmailField("correo", max_length=254)
    relationship = models.CharField("relación", max_length=80, blank=True)
    can_receive = models.BooleanField("puede recibir paquetes", default=False)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SIN_INVITAR)
    linked_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="trusted_by"
    )
    responded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["owner", "email"], name="people_person_unique_email_per_owner"),
            models.CheckConstraint(
                condition=Q(status__in=["sin_invitar", "invitada", "aceptada", "rechazada", "revocada"]),
                name="people_person_status_valid",
            ),
            # Solo hay cuenta vinculada si la invitación está aceptada, y nunca es el propio titular.
            models.CheckConstraint(
                condition=Q(linked_user__isnull=True) | Q(status="aceptada"), name="people_person_linked_only_if_accepted"
            ),
            models.CheckConstraint(
                condition=Q(linked_user__isnull=True) | ~Q(linked_user=F("owner")), name="people_person_not_self"
            ),
        ]

    def save(self, *args, **kwargs):
        self.email = (self.email or "").strip().lower()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.name


class Invitation(models.Model):
    """Una invitación concreta. Solo vale la última pendiente de cada persona; caduca y es de un solo uso."""

    person = models.ForeignKey(TrustedPerson, on_delete=models.CASCADE, related_name="invitations")
    code_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def is_usable(self) -> bool:
        return self.used_at is None and self.expires_at > timezone.now() and self.person.status == TrustedPerson.Status.INVITADA
