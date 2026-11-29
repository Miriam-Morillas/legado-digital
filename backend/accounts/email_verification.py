"""Verificación del correo (manual «Login y sesiones», §9; SPEC §13.2). Capa de servicio.

Mismo patrón que la recuperación: código aleatorio de `secrets`, solo su SHA-256 en la base de datos, caducidad de
24 horas y un solo uso. Se pide y se confirma con la sesión abierta. Cinco intentos fallidos anulan el código.
El código nunca se devuelve en una respuesta ni se registra: solo viaja en el correo (en la demo, el buzón de
desarrollo del servidor). La versión real no envía correos, así que no ofrece la verificación.
"""

import hashlib
import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import User

TTL = timedelta(hours=24)
MAX_FAILURES = 5
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # sin 0/O ni 1/I para poder copiarlo a mano


class EmailVerificationError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def _normalize(code: str) -> str:
    raw = "".join(ch for ch in (code or "").upper() if ch.isalnum())
    return f"{raw[:5]}-{raw[5:]}" if len(raw) == 10 else ""


def available() -> bool:
    return settings.LEGADO_MODE != "real"


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def request_code(user: User) -> None:
    """Genera un código nuevo (anula el anterior) y lo envía al correo de la cuenta."""
    if not available():
        raise EmailVerificationError("email_unavailable")
    if user.email_verified_at is not None:
        raise EmailVerificationError("already_verified")
    code = new_code()
    user.email_verification_hash = _hash(code)
    user.email_verification_expires = timezone.now() + TTL
    user.email_verification_failures = 0
    user.save(update_fields=["email_verification_hash", "email_verification_expires", "email_verification_failures"])
    send_mail(
        subject="Código para verificar tu correo (demo)",
        message=(
            f"Hola, {user.display_name}:\n\n"
            "Para confirmar que este correo es tuyo, escribe este código en la app, en «Mi cuenta» → «Verificar el correo»:\n\n"
            f"    {code}\n\n"
            "Caduca en 24 horas y solo sirve una vez.\n\n"
            "Si no lo has pedido tú, puedes ignorar este mensaje.\n\n"
            "— Legado Digital (demo con datos ficticios). Este mensaje no se envía por internet: "
            "queda en el buzón de desarrollo del servidor."
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
    )


def confirm_code(user: User, code: str) -> None:
    """Marca el correo como verificado si el código es el vigente de esta cuenta. Si no, cuenta un fallo."""
    stored = user.email_verification_hash
    expires = user.email_verification_expires
    candidate = _normalize(code)
    expired = expires is None or expires <= timezone.now()
    if stored and not expired and candidate and hmac.compare_digest(stored, _hash(candidate)):
        user.email_verified_at = timezone.now()
        user.email_verification_hash = ""
        user.email_verification_expires = None
        user.email_verification_failures = 0
        user.save(update_fields=["email_verified_at", "email_verification_hash", "email_verification_expires", "email_verification_failures"])
        return
    if stored:
        user.email_verification_failures += 1
        fields = ["email_verification_failures"]
        if user.email_verification_failures >= MAX_FAILURES or expired:
            user.email_verification_hash = ""
            user.email_verification_expires = None
            fields += ["email_verification_hash", "email_verification_expires"]
        user.save(update_fields=fields)
    raise EmailVerificationError("invalid_code")
