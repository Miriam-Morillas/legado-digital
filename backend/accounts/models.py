"""Usuarios de Legado Digital: acceso con correo y un único rol por cuenta (SPEC §5)."""

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models import Q


def normalize_email(value: str) -> str:
    """El correo se guarda en minúsculas y sin espacios: así es único sin distinguir mayúsculas."""
    return (value or "").strip().lower()


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra):
        email = normalize_email(email)
        if not email:
            raise ValueError("El correo es obligatorio.")
        user = self.model(email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra["is_staff"] = True
        extra["is_superuser"] = True
        return self._create_user(email, password, **extra)

    def get_by_natural_key(self, email):
        return self.get(email=normalize_email(email))


class User(AbstractUser):
    class Role(models.TextChoices):
        TITULAR = "titular", "Titular"
        REVISOR = "revisor", "Revisor"
        ASEGURADORA = "aseguradora", "Representante de aseguradora"

    username = None
    first_name = None
    last_name = None
    email = models.EmailField("correo electrónico", max_length=254, unique=True)
    display_name = models.CharField("nombre visible", max_length=80)
    role = models.CharField("rol", max_length=20, choices=Role.choices, default=Role.TITULAR)
    # Hash del código de recuperación (accounts/recovery.py); el código solo se muestra una vez.
    recovery_code_hash = models.CharField(max_length=64, blank=True, default="")
    # Verificación en dos pasos (accounts/mfa.py): secretos TOTP cifrados con el llavero, nunca en claro.
    mfa_secret = models.TextField(blank=True, default="")
    mfa_pending = models.TextField(blank=True, default="")
    mfa_enabled_at = models.DateTimeField(null=True, blank=True)
    mfa_last_step = models.BigIntegerField(default=0)  # último intervalo TOTP aceptado: impide repetir un código
    mfa_failures = models.PositiveIntegerField(default=0)  # fallos seguidos del segundo factor
    mfa_locked_until = models.DateTimeField(null=True, blank=True)  # bloqueo temporal creciente
    # Verificación del correo (accounts/email_verification.py): solo el hash del código, 24 h, un solo uso.
    email_verified_at = models.DateTimeField(null=True, blank=True)
    email_verification_hash = models.CharField(max_length=64, blank=True, default="")
    email_verification_expires = models.DateTimeField(null=True, blank=True)
    email_verification_failures = models.PositiveSmallIntegerField(default=0)

    USERNAME_FIELD = "email"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = ["display_name"]

    objects = UserManager()

    class Meta:
        verbose_name = "usuario"
        constraints = [
            models.CheckConstraint(
                condition=Q(role__in=["titular", "revisor", "aseguradora"]), name="accounts_user_role_valid"
            ),
        ]

    def save(self, *args, **kwargs):
        self.email = normalize_email(self.email)
        super().save(*args, **kwargs)

    def get_full_name(self) -> str:
        return self.display_name

    def get_short_name(self) -> str:
        return self.display_name

    @property
    def is_titular(self) -> bool:
        return self.role == self.Role.TITULAR

    def __str__(self) -> str:
        return f"{self.display_name} ({self.role})"


class Session(models.Model):
    """Sesión en servidor (manual «Login y sesiones», SPEC §13.2). El id es el SHA-256 del token: el token solo
    existe en la cookie del cliente. Si alguien roba la tabla, no puede usar las sesiones."""

    id = models.CharField(primary_key=True, max_length=64)  # SHA-256 hexadecimal del token, nunca el token
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sessions")
    created_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    user_agent = models.CharField(max_length=200, blank=True, default="")  # para «sesiones abiertas»

    class Meta:
        verbose_name = "sesión"
        indexes = [models.Index(fields=["user"], name="accounts_session_user_idx")]


class MfaBackupCode(models.Model):
    """Código de respaldo de un solo uso para la verificación en dos pasos. Solo se guarda su HMAC (accounts/mfa.py)."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="mfa_backup_codes")
    code_hash = models.CharField(max_length=64, db_index=True)  # HMAC-SHA256 con clave del servidor
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "código de respaldo"


class MfaRecoveryRequest(models.Model):
    """Recuperación asistida de la verificación en dos pasos (se han perdido el móvil y los códigos de respaldo).
    Solo se pide tras escribir bien la contraseña; hay una espera obligatoria con aviso al correo de la cuenta; el
    titular puede cancelarla; y al final la aprueba una persona revisora (en la demo, con evidencia ficticia)."""

    class State(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        CANCELADA = "cancelada", "Cancelada"
        APROBADA = "aprobada", "Aprobada"
        RECHAZADA = "rechazada", "Rechazada"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="mfa_recovery_requests")
    state = models.CharField(max_length=12, choices=State.choices, default=State.PENDIENTE)
    created_at = models.DateTimeField()
    available_at = models.DateTimeField()  # antes de esta fecha no se puede aprobar
    decided_at = models.DateTimeField(null=True, blank=True)
    reviewer = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    evidence = models.TextField(blank=True)  # ficticia, rotulada como simulación
    # HMAC de la contraseña y de la MFA al pedirla (accounts/mfa.py): si cambian, ya no se puede aprobar.
    account_state = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["user"], condition=Q(state="pendiente"), name="una_recuperacion_pendiente_por_cuenta"),
        ]
