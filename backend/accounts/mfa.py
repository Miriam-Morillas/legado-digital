"""Verificación en dos pasos (MFA) con TOTP estándar (RFC 6238, apps de autenticación como Aegis, FreeOTP o la de
Microsoft/Google). Sin criptografía propia: los códigos los calcula y comprueba pyotp; el secreto se guarda cifrado con
AES-256-GCM y el llavero aparte (documents/crypto.py), nunca en claro en PostgreSQL.

- Un código ya usado no vale otra vez (se guarda el último intervalo aceptado).
- Se acepta un intervalo de margen (±30 s) por diferencias de reloj.
- Códigos de respaldo de un solo uso (unos 50 bits aleatorios), guardados como HMAC-SHA256 con una clave del servidor:
  una sola consulta por intento, sin coste de CPU que se pueda provocar desde fuera.
- Fallos seguidos → bloqueo temporal creciente guardado en la base de datos (no se borra al reiniciar el servidor).
- Al iniciar sesión con MFA, el servidor no entrega el token hasta comprobar el segundo factor: entre medias solo hay
  un «reto» firmado que caduca a los 5 minutos, deja de valer en cuanto se usa o cambian la contraseña o la MFA, y no
  lleva nada derivado de la contraseña.
"""

import base64
import datetime as dt
import secrets

import pyotp
import segno
from django.db import transaction
from django.core import signing
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from documents import crypto

ISSUER = "Legado Digital"
CHALLENGE_SALT = "legado.mfa.reto"
CHALLENGE_MAX_AGE = 300  # segundos
BACKUP_COUNT = 10
BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
LOCK_AFTER = 5  # fallos seguidos antes del primer bloqueo
LOCK_BASE = dt.timedelta(minutes=15)  # se duplica en cada bloqueo siguiente
LOCK_MAX = dt.timedelta(hours=24)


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


# ── bloqueo por fallos seguidos ──
def locked_until(user):
    until = user.mfa_locked_until
    return until if until and until > timezone.now() else None


def _register(user, ok: bool) -> None:
    """Cuenta los fallos seguidos. A partir de LOCK_AFTER, bloquea 15 min, luego 30, 60… (máximo 24 h)."""
    if ok:
        if user.mfa_failures or user.mfa_locked_until:
            user.mfa_failures, user.mfa_locked_until = 0, None
            user.save(update_fields=["mfa_failures", "mfa_locked_until"])
        return
    user.mfa_failures += 1
    if user.mfa_failures >= LOCK_AFTER and user.mfa_failures % LOCK_AFTER == 0:
        rounds = user.mfa_failures // LOCK_AFTER
        user.mfa_locked_until = timezone.now() + min(LOCK_BASE * (2 ** (rounds - 1)), LOCK_MAX)
    user.save(update_fields=["mfa_failures", "mfa_locked_until"])


def _clean_totp(code: str) -> str | None:
    cleaned = (code or "").replace(" ", "").replace("-", "")
    return cleaned if len(cleaned) == 6 and cleaned.isdigit() else None


def _accept_totp(user, secret: str, code: str) -> bool:
    """Comprueba un código TOTP con ±1 intervalo y rechaza los intervalos ya usados (sin repeticiones)."""
    code = _clean_totp(code)
    if code is None:
        return False
    totp = pyotp.TOTP(secret)
    current = totp.timecode(timezone.now())
    for offset in (0, -1, 1):
        step = current + offset
        if step <= user.mfa_last_step:
            continue
        if constant_time_compare(totp.generate_otp(step), code):
            user.mfa_last_step = step
            user.save(update_fields=["mfa_last_step"])
            return True
    return False


# ── códigos de respaldo ──
def _normalize_backup(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def _backup_digest(normalized: str) -> str:
    return salted_hmac("legado.mfa.respaldo", normalized, algorithm="sha256").hexdigest()


def new_backup_codes(user) -> list[str]:
    from .models import MfaBackupCode

    codes = []
    with transaction.atomic():
        MfaBackupCode.objects.filter(user=user).delete()
        for _ in range(BACKUP_COUNT):
            raw = "".join(secrets.choice(BACKUP_ALPHABET) for _ in range(10))
            MfaBackupCode.objects.create(user=user, code_hash=_backup_digest(raw))
            codes.append(f"{raw[:5]}-{raw[5:]}")
    return codes


def _accept_backup(user, code: str) -> bool:
    from .models import MfaBackupCode

    normalized = _normalize_backup(code)
    if len(normalized) != 10:
        return False
    used = MfaBackupCode.objects.filter(user=user, code_hash=_backup_digest(normalized), used_at__isnull=True).update(used_at=timezone.now())
    return used == 1


def backup_codes_left(user) -> int:
    from .models import MfaBackupCode

    return MfaBackupCode.objects.filter(user=user, used_at__isnull=True).count()


def _backup_codes_used(user) -> int:
    from .models import MfaBackupCode

    return MfaBackupCode.objects.filter(user=user, used_at__isnull=False).count()


# ── activar, comprobar, desactivar ──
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
        user.mfa_failures, user.mfa_locked_until = 0, None
        user.save(update_fields=["mfa_secret", "mfa_pending", "mfa_enabled_at", "mfa_last_step", "mfa_failures", "mfa_locked_until"])
        return new_backup_codes(user)


def verify(user, code: str) -> str | None:
    """Comprueba el segundo factor (con la fila bloqueada por quien llama). Devuelve «totp», «respaldo» o None.
    Cuenta los fallos y aplica el bloqueo temporal; con la cuenta bloqueada no comprueba nada."""
    if not is_enabled(user) or locked_until(user):
        return None
    kind = None
    if _accept_totp(user, _open(user, user.mfa_secret, "activa"), code):
        kind = "totp"
    elif _accept_backup(user, code):
        kind = "respaldo"
    _register(user, kind is not None)
    return kind


def disable(user) -> None:
    from .models import MfaBackupCode

    with transaction.atomic():
        user.mfa_secret = ""
        user.mfa_pending = ""
        user.mfa_enabled_at = None
        user.mfa_last_step = 0
        user.mfa_failures, user.mfa_locked_until = 0, None
        user.save(update_fields=["mfa_secret", "mfa_pending", "mfa_enabled_at", "mfa_last_step", "mfa_failures", "mfa_locked_until"])
        MfaBackupCode.objects.filter(user=user).delete()


# ── reto del inicio de sesión ──
def _challenge_state(user) -> str:
    """Huella del estado que el reto debe encontrar intacto: cambia al cambiar la contraseña, al activar o desactivar
    la MFA y en cuanto se acepta un código (TOTP o de respaldo). Así el reto sirve una sola vez. No expone nada."""
    material = f"{user.pk}|{user.password}|{user.mfa_enabled_at}|{user.mfa_last_step}|{_backup_codes_used(user)}"
    return salted_hmac(CHALLENGE_SALT, material, algorithm="sha256").hexdigest()


def issue_challenge(user) -> str:
    return signing.dumps({"u": user.pk, "h": _challenge_state(user)}, salt=CHALLENGE_SALT, compress=True)


def user_for_challenge(challenge: str):
    from .models import User

    try:
        data = signing.loads(challenge or "", salt=CHALLENGE_SALT, max_age=CHALLENGE_MAX_AGE)
    except signing.BadSignature:  # incluye SignatureExpired
        return None
    user = User.objects.filter(pk=data.get("u"), is_active=True).first()
    if user is None or not is_enabled(user) or not constant_time_compare(_challenge_state(user), str(data.get("h", ""))):
        return None
    return user


# ── recuperación asistida ──
def _mail(user, subject: str, body: str) -> None:
    from django.conf import settings
    from django.core.mail import send_mail

    send_mail(
        subject=f"{subject} (demo)",
        message=f"Hola, {user.display_name}:\n\n{body}\n\n— Legado Digital (demo). Mensaje simulado en el buzón de desarrollo.",
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
    )


RECOVERY_COOLDOWN = dt.timedelta(hours=24)  # una solicitud nueva por cuenta y día, contando las ya resueltas


def recovery_available() -> bool:
    """Solo en la demo: en la versión real no hay correo saliente ni personas revisoras, y sin ellas este proceso no
    tendría sus dos protecciones (avisar al titular y una decisión humana). Lo que no se puede garantizar, no se ofrece."""
    from django.conf import settings

    return getattr(settings, "LEGADO_MODE", "demo") == "demo"


def _account_state(user) -> str:
    """Huella de la contraseña y de la MFA en el momento de pedir: si cambian, la solicitud ya no vale."""
    return salted_hmac("legado.mfa.recuperacion", f"{user.pk}|{user.password}|{user.mfa_enabled_at}", algorithm="sha256").hexdigest()


def pending_recovery(user):
    from .models import MfaRecoveryRequest

    return MfaRecoveryRequest.objects.filter(user=user, state=MfaRecoveryRequest.State.PENDIENTE).first()


def request_recovery(user):
    """Crea la solicitud (o devuelve la que ya hay). Avisa al correo de la cuenta. No cambia nada más.
    Lanza PermissionError si se pidió otra hace menos de 24 h (evita avisos repetidos)."""
    from django.conf import settings
    from django.db import IntegrityError

    from continuity import clock

    from .models import MfaRecoveryRequest

    existing = pending_recovery(user)
    if existing:
        return existing, False
    now = clock.now()
    if MfaRecoveryRequest.objects.filter(user=user, created_at__gte=now - RECOVERY_COOLDOWN).exists():
        raise PermissionError("Ya se pidió una recuperación asistida hace menos de 24 horas. Vuelve a intentarlo mañana.")
    try:
        with transaction.atomic():
            req = MfaRecoveryRequest.objects.create(
                user=user,
                created_at=now,
                available_at=now + dt.timedelta(days=settings.MFA_RECOVERY_WAIT_DAYS),
                account_state=_account_state(user),
            )
    except IntegrityError:  # otra petición simultánea la ha creado: se devuelve esa
        return pending_recovery(user), False
    _mail(
        user,
        "Han pedido desactivar tu verificación en dos pasos",
        "Alguien que conoce tu contraseña ha pedido la recuperación asistida de tu verificación en dos pasos. "
        f"No se podrá aprobar antes del {req.available_at:%d/%m/%Y}.\n\n"
        "Si has sido tú, no tienes que hacer nada. Si no has sido tú: entra en la app con tu móvil (al pasar el "
        "segundo paso la solicitud se cancela sola) o, si ya tienes la app abierta, cancélala en «Mi cuenta». "
        "Después cambia tu contraseña: al cambiarla, la solicitud también queda anulada.",
    )
    return req, True


def cancel_recovery(user) -> bool:
    """Cancela la solicitud pendiente con una sola actualización condicional: si una revisora la está resolviendo a la
    vez, gana quien llegue primero y nunca queda «cancelada» una solicitud ya aprobada."""
    from continuity import clock

    from .models import MfaRecoveryRequest

    updated = MfaRecoveryRequest.objects.filter(user=user, state=MfaRecoveryRequest.State.PENDIENTE).update(
        state=MfaRecoveryRequest.State.CANCELADA, decided_at=clock.now()
    )
    return updated == 1


def decide_recovery(req_id: int, reviewer, approve: bool, evidence: str):
    """Decisión de una persona revisora. Aprobar desactiva la MFA y cierra todas las sesiones de la cuenta."""
    from continuity import clock

    from .models import MfaRecoveryRequest, User

    evidence = (evidence or "").strip()
    if len(evidence) < 10:
        raise ValueError("Describe la comprobación realizada (al menos 10 caracteres).")
    with transaction.atomic():
        req = MfaRecoveryRequest.objects.select_for_update().filter(pk=req_id).first()
        if req is None or req.state != MfaRecoveryRequest.State.PENDIENTE:
            raise LookupError("La solicitud no existe o ya está resuelta.")
        if req.user_id == reviewer.pk:
            raise PermissionError("Nadie puede resolver su propia solicitud.")
        if approve and not recovery_available() and not is_enabled(reviewer):
            raise PermissionError("Para aprobar, la cuenta revisora necesita su propia verificación en dos pasos.")
        now = clock.now()
        if approve and now < req.available_at:
            raise PermissionError("Todavía no ha terminado la espera obligatoria.")
        user = User.objects.select_for_update().get(pk=req.user_id)
        annulled = approve and req.account_state != _account_state(user)
        if annulled:
            # La contraseña o la MFA han cambiado desde la solicitud: la persona titular ha actuado; queda anulada.
            req.state, req.decided_at = MfaRecoveryRequest.State.CANCELADA, now
            req.save(update_fields=["state", "decided_at"])
        else:
            req.state = MfaRecoveryRequest.State.APROBADA if approve else MfaRecoveryRequest.State.RECHAZADA
            req.decided_at, req.reviewer = now, reviewer
            req.evidence = "[SIMULACIÓN — no es una verificación real] " + evidence[:2000]
            req.save(update_fields=["state", "decided_at", "reviewer", "evidence"])
            if approve:
                disable(user)
                user.auth_token_set.all().delete()
    if annulled:  # fuera de la transacción: la anulación ya está guardada
        raise PermissionError("La cuenta ha cambiado su contraseña o su verificación desde la solicitud: queda anulada.")
    if approve:
        _mail(
            user,
            "Tu verificación en dos pasos se ha desactivado",
            "Una persona revisora ha aprobado la recuperación asistida. Ya puedes entrar solo con tu contraseña. "
            "Te recomendamos volver a activar la verificación en dos pasos en «Mi cuenta».",
        )
    else:
        _mail(user, "Recuperación asistida no aprobada", "Una persona revisora no ha aprobado la recuperación asistida de tu verificación en dos pasos.")
    return req
