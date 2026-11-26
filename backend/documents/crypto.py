"""Cifrado de documentos en el servidor (SPEC T-02, SECURITY §4).

AES-256-GCM con la biblioteca `cryptography`. Cada objeto usa una clave propia derivada con HKDF-SHA256 de una
clave maestra identificada y una sal aleatoria. El nonce es aleatorio de 96 bits (una sola vez por clave derivada,
porque la sal es nueva en cada cifrado). Los datos asociados (AAD) atan el cifrado a su objeto: tipo, id, propietario
y versión. Si alguien mueve un archivo a otro registro, o lo manipula, el descifrado falla entero.

Formato v1 (bytes):
    b"LDE1" | versión (1) | len(key_id) (1) | key_id (ASCII) | sal (16) | nonce (12) | texto cifrado + etiqueta (16)

Las claves maestras viven en el llavero (LEGADO_KEYRING_DIR): fuera del repositorio, de PostgreSQL y de la carpeta de
archivos cifrados. Es cifrado en el servidor: quien opere el servidor y tenga el llavero puede descifrar.
"""

from __future__ import annotations

import base64
import os
import re
import secrets
from dataclasses import dataclass
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings

MAGIC = b"LDE1"
FORMAT_VERSION = 1
SALT_LEN = 16
NONCE_LEN = 12
KEY_ID_RE = re.compile(r"^[a-z0-9-]{1,32}$")


class KeyringError(Exception):
    """El llavero no está disponible o no contiene la clave necesaria. Nunca incluye material de clave."""


class IntegrityError(Exception):
    """El archivo cifrado está dañado, manipulado o no corresponde a este objeto."""


@dataclass(frozen=True)
class Keyring:
    path: Path

    @classmethod
    def from_settings(cls) -> "Keyring":
        return cls(Path(settings.LEGADO_KEYRING_DIR))

    def current_id(self) -> str:
        try:
            key_id = (self.path / "current").read_text(encoding="ascii").strip()
        except OSError as exc:
            raise KeyringError("No hay clave activa en el llavero.") from exc
        if not KEY_ID_RE.match(key_id):
            raise KeyringError("Identificador de clave no válido en el llavero.")
        return key_id

    def key(self, key_id: str) -> bytes:
        if not KEY_ID_RE.match(key_id):
            raise KeyringError("Identificador de clave no válido.")
        try:
            raw = base64.b64decode((self.path / f"{key_id}.key").read_text(encoding="ascii").strip(), validate=True)
        except (OSError, ValueError) as exc:
            raise KeyringError(f"Falta la clave «{key_id}» en el llavero.") from exc
        if len(raw) != 32:
            raise KeyringError(f"La clave «{key_id}» no tiene 32 bytes.")
        return raw

    def create(self, rotate: bool = False) -> tuple[str, bool]:
        """Crea la primera clave (o una nueva si rotate). Idempotente: sin rotate no cambia una clave existente."""
        self.path.mkdir(parents=True, exist_ok=True)
        try:
            existing = self.current_id()
        except KeyringError:
            existing = None
        if existing and not rotate:
            self.key(existing)  # comprueba que se puede leer
            return existing, False
        n = 1
        while (self.path / f"k{n}.key").exists():
            n += 1
        key_id = f"k{n}"
        _write_private(self.path / f"{key_id}.key", base64.b64encode(secrets.token_bytes(32)).decode() + "\n")
        _write_private(self.path / "current", key_id + "\n")
        return key_id, True


def _write_private(path: Path, text: str) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as fh:
        fh.write(text)


def _derive(master: bytes, salt: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=b"legado-digital/documento/v1").derive(master)


def associated_data(kind: str, object_id: int, owner_id: int, version: int) -> bytes:
    return f"legado|{kind}|{object_id}|{owner_id}|{version}".encode()


def encrypt(plaintext: bytes, aad: bytes, keyring: Keyring | None = None) -> bytes:
    keyring = keyring or Keyring.from_settings()
    key_id = keyring.current_id()
    salt, nonce = secrets.token_bytes(SALT_LEN), secrets.token_bytes(NONCE_LEN)
    ciphertext = AESGCM(_derive(keyring.key(key_id), salt)).encrypt(nonce, plaintext, aad)
    kid = key_id.encode("ascii")
    return MAGIC + bytes([FORMAT_VERSION, len(kid)]) + kid + salt + nonce + ciphertext


def decrypt(blob: bytes, aad: bytes, keyring: Keyring | None = None) -> bytes:
    """Devuelve el contenido completo o lanza una excepción: nunca contenido parcial."""
    keyring = keyring or Keyring.from_settings()
    if len(blob) < 4 + 2 + 1 + SALT_LEN + NONCE_LEN + 16 or blob[:4] != MAGIC or blob[4] != FORMAT_VERSION:
        raise IntegrityError("Formato de archivo cifrado no reconocido.")
    kid_len = blob[5]
    pos = 6 + kid_len
    try:
        key_id = blob[6:pos].decode("ascii")
    except UnicodeDecodeError as exc:
        raise IntegrityError("Cabecera dañada.") from exc
    salt, nonce = blob[pos : pos + SALT_LEN], blob[pos + SALT_LEN : pos + SALT_LEN + NONCE_LEN]
    ciphertext = blob[pos + SALT_LEN + NONCE_LEN :]
    master = keyring.key(key_id)  # KeyringError si falta
    try:
        return AESGCM(_derive(master, salt)).decrypt(nonce, ciphertext, aad)
    except InvalidTag as exc:
        raise IntegrityError("El archivo no supera la comprobación de integridad.") from exc


def key_id_of(blob: bytes) -> str | None:
    if len(blob) < 6 or blob[:4] != MAGIC:
        return None
    return blob[6 : 6 + blob[5]].decode("ascii", errors="replace")
