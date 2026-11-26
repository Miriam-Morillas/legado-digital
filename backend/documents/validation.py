"""Validación de archivos en el servidor (SECURITY §3, T12): tipo por contenido real, extensión y nombre."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from django.conf import settings
from django.core.files.uploadhandler import StopUpload, TemporaryFileUploadHandler


@dataclass(frozen=True)
class Kind:
    content_type: str
    extensions: tuple[str, ...]
    label: str


KINDS = {
    "pdf": Kind("application/pdf", (".pdf",), "PDF"),
    "png": Kind("image/png", (".png",), "PNG"),
    "jpg": Kind("image/jpeg", (".jpg", ".jpeg"), "JPG"),
    "txt": Kind("text/plain; charset=utf-8", (".txt",), "TXT"),
}


class RejectedFile(Exception):
    """Mensaje pensado para la persona usuaria."""


def detect(data: bytes) -> str | None:
    """Tipo por los primeros bytes (no por lo que diga el cliente)."""
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if b"\x00" not in data:
        try:
            data.decode("utf-8")
            return "txt"
        except UnicodeDecodeError:
            return None
    return None


def clean_filename(name: str) -> str:
    """Solo el nombre (sin rutas), sin caracteres de control ni separadores, como mucho 120 caracteres."""
    name = unicodedata.normalize("NFC", name or "")
    name = re.split(r"[\\/]", name)[-1]
    name = "".join(ch for ch in name if unicodedata.category(ch)[0] != "C")
    name = re.sub(r"[<>:\"|?*]", "_", name).strip(" .")
    if len(name) > 120:
        stem, dot, ext = name.rpartition(".")
        name = (stem[: 120 - len(ext) - 1] + "." + ext) if dot and len(ext) <= 5 else name[:120]
    return name


def check(name: str, data: bytes) -> tuple[str, str]:
    """Devuelve (nombre limpio, tipo) o lanza RejectedFile."""
    name = clean_filename(name)
    if not name:
        raise RejectedFile("El archivo no tiene un nombre válido.")
    if not data:
        raise RejectedFile("El archivo está vacío.")
    if len(data) > settings.DOCUMENT_MAX_BYTES:
        raise RejectedFile(too_large_message())
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    allowed = {e for k in KINDS.values() for e in k.extensions}
    if ext not in allowed:
        raise RejectedFile("Solo se admiten documentos PDF, TXT, JPG y PNG.")
    kind = detect(data)
    if kind is None or ext not in KINDS[kind].extensions:
        raise RejectedFile(
            "El contenido del archivo no corresponde a su extensión. Solo se admiten PDF, TXT, JPG y PNG auténticos."
        )
    return name, kind


def too_large_message() -> str:
    return f"El archivo supera el tamaño máximo de {settings.DOCUMENT_MAX_BYTES // (1024 * 1024)} MB."


class LimitedUploadHandler(TemporaryFileUploadHandler):
    """Corta la subida en cuanto pasa del límite, sin guardar en disco un archivo enorme."""

    @staticmethod
    def limit() -> int:
        return settings.DOCUMENT_MAX_BYTES + 64 * 1024  # margen para las cabeceras del formulario

    def _stop(self):
        self.request.legado_upload_too_large = True  # la vista lo usa para dar el mensaje correcto
        raise StopUpload(connection_reset=False)

    def handle_raw_input(self, input_data, META, content_length, boundary, encoding=None):
        if content_length and content_length > self.limit():
            self._stop()
        return super().handle_raw_input(input_data, META, content_length, boundary, encoding)

    def receive_data_chunk(self, raw_data, start):
        if start + len(raw_data) > settings.DOCUMENT_MAX_BYTES:
            self._stop()
        return super().receive_data_chunk(raw_data, start)
