"""Verificación en dos pasos (MFA) con TOTP estándar (RFC 6238, apps de autenticación como Aegis, FreeOTP o la de
Microsoft/Google). Sin criptografía propia: los códigos los calcula y comprueba pyotp; el secreto se guarda cifrado con
AES-256-GCM y el llavero aparte (documents/crypto.py), nunca en claro en PostgreSQL.

- Un código ya usado no vale otra vez (se guarda el último intervalo aceptado).
- Se acepta un intervalo de margen (±30 s) por diferencias de reloj.
- Códigos de respaldo de un solo uso, guardados con el hasher de contraseñas de Django (Argon2).
- Al iniciar sesión con MFA, el servidor no entrega el token hasta comprobar el segundo factor: entre medias solo hay
  un «reto» firmado que caduca a los 5 minutos y no da acceso a nada por sí solo.
"""

import base64
import secrets

import pyotp
import segno
from django.contrib.auth.hashers import check_password, make_password
from django.core import signing
from django.db import transaction
from django.utils import timezone

from documents import crypto

ISSUER = "Legado Digital"
CHALLENGE_SALT = "legado.mfa.reto"
CHALLENGE_MAX_AGE = 300  # segundos
BACKUP_COUNT = 10
BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def _aad(user, purpose: str) -> bytes:
    return crypto.associated_data(f"mfa-{purpose}", user.pk, user.pk, 1)


def _seal(user, secret: str, purpose: str) -> str:
    return base64.b64encode(crypto.encrypt(secret.encode("ascii"), _aad(user, purpose))).decode("ascii")


def _open(user, sealed: str, purpose: str) -> str:
    return crypto.decrypt(base64.b64decode(sealed), _aad(user, purpose)).decode("ascii")


def is_enabled(user) -> bool:
    return bool(user.mfa_enabled_at and user.mfa_secret)


def qr_matrix(uri: str) -> list[str]:
    """Matriz del código QR como filas de «0» y «1»: la app la dibuja sin cargar imágenes ni código externo."""
    qr = segno.make(uri, error="m")
    return ["".join("1" if cell else "0" for cell in row) for row in qr.matrix]


def start_setup(user) -> dict:
    """Prepara un secreto nuevo (pendiente hasta confirmarlo con un código). No activa nada todavía."""
    secret = pyotp.random_base32()  # 160 bits
    user.mfa_pending = _seal(user, secret, "pendiente")
    user.save(update_fields=["mfa_pending"])
    uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name=ISSUER)
    return {"secret": secret, "otpauth_uri": uri, "qr": qr_matrix(uri)}


def _accept_totp(user, secret: str, code: str) -> bool:
    """Comprueba un código TOTP con ±1 intervalo y rechaza los intervalos ya usados (sin repeticiones)."""
    code = "".join(ch for ch in code if ch.isdigit())
    if len(code) != 6:
        return False
    totp = pyotp.TOTP(secret)
    now = timezone.now()
    current = totp.timecode(now)
    for offset in (0, -1, 1):
        step = current + offset
        if step <= user.mfa_last_step:
            continue
        if secrets.compare_digest(totp.generate_otp(step), code):
            user.mfa_last_step = step
            user.save(update_fields=["mfa_last_step"])
            return True
    return False


def new_backup_codes(user) -> list[str]:
    from .models import MfaBackupCode

    codes = []
    with transaction.atomic():
        MfaBackupCode.objects.filter(user=user).delete()
        for _ in range(BACKUP_COUNT):
            raw = "".join(secrets.choice(BACKUP_ALPHABET) for _ in range(10))
            code = f"{raw[:5]}-{raw[5:]}"
            MfaBackupCode.objects.create(user=user, code_hash=make_password(_normalize_backup(code)))
            codes.append(code)
    return codes


def _normalize_backup(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def _accept_backup(user, code: str) -> bool:
    from .models import MfaBackupCode

    normalized = _normalize_backup(code)
    if len(normalized) != 10:
        return False
    for item in MfaBackupCode.objects.filter(user=user, used_at__isnull=True):
        if check_password(normalized, item.code_hash):
            item.used_at = timezone.now()
            item.save(update_fields=["used_at"])
            return True
    return False


def confirm_setup(user, code: str) -> list[str] | None:
    """Activa la MFA si el código corresponde al secreto pendiente. Devuelve los códigos de respaldo (una sola vez)."""
    if not user.mfa_pending:
        return None
    secret = _open(user, user.mfa_pending, "pendiente")
    user.mfa_last_step = 0
    if not _accept_totp(user, secret, code):
        return None
    with transaction.atomic():
        user.mfa_secret = _seal(user, secret, "activa")
        user.mfa_pending = ""
        user.mfa_enabled_at = timezone.now()
        user.save(update_fields=["mfa_secret", "mfa_pending", "mfa_enabled_at", "mfa_last_step"])
        return new_backup_codes(user)


def verify(user, code: str) -> str | None:
    """Comprueba el segundo factor de una cuenta con MFA. Devuelve «totp», «respaldo» o None."""
    if not is_enabled(user):
        return None
    if _accept_totp(user, _open(user, user.mfa_secret, "activa"), code):
        return "totp"
    if _accept_backup(user, code):
        return "respaldo"
    return None


def disable(user) -> None:
    from .models import MfaBackupCode

    with transaction.atomic():
        user.mfa_secret = ""
        user.mfa_pending = ""
        user.mfa_enabled_at = None
        user.mfa_last_step = 0
        user.save(update_fields=["mfa_secret", "mfa_pending", "mfa_enabled_at", "mfa_last_step"])
        MfaBackupCode.objects.filter(user=user).delete()


def backup_codes_left(user) -> int:
    from .models import MfaBackupCode

    return MfaBackupCode.objects.filter(user=user, used_at__isnull=True).count()


def issue_challenge(user) -> str:
    """Reto firmado para el segundo paso del inicio de sesión. Incluye una huella de la contraseña actual: si la
    contraseña cambia entre medias, el reto deja de valer."""
    return signing.dumps({"u": user.pk, "p": user.password[-16:]}, salt=CHALLENGE_SALT, compress=True)


def user_for_challenge(challenge: str):
    from .models import User

    try:
        data = signing.loads(challenge or "", salt=CHALLENGE_SALT, max_age=CHALLENGE_MAX_AGE)
    except signing.BadSignature:  # incluye SignatureExpired
        return None
    user = User.objects.filter(pk=data.get("u"), is_active=True).first()
    if user is None or not secrets.compare_digest(user.password[-16:], str(data.get("p", ""))) or not is_enabled(user):
        return None
    return user
