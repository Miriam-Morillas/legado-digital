"""Código de recuperación (versión sin correo): se entrega una sola vez al registrarse y sirve para elegir una
contraseña nueva si se olvida. Solo se guarda su hash. Tiene unos 98 bits aleatorios: SHA-256 basta (no es una
contraseña elegida por una persona), y la comparación es de tiempo constante."""

import hashlib
import hmac
import secrets

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sin 0/O ni 1/I/L, para copiarlo a mano sin confusiones
LENGTH = 20


def normalize(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def digest(code: str) -> str:
    return hashlib.sha256(("legado-recuperacion:" + normalize(code)).encode()).hexdigest()


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))
    return "-".join(raw[i : i + 5] for i in range(0, LENGTH, 5))


def issue(user) -> str:
    """Genera un código nuevo para la cuenta (el anterior deja de valer) y devuelve el texto, que no se guarda."""
    code = new_code()
    user.recovery_code_hash = digest(code)
    user.save(update_fields=["recovery_code_hash"])
    return code


def matches(user, code: str) -> bool:
    stored = getattr(user, "recovery_code_hash", "") or ""
    return bool(stored) and hmac.compare_digest(stored, digest(code))
