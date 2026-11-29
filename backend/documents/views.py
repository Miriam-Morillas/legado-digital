"""API de documentos privados (M10). Solo el titular ve, descarga, modifica o borra los suyos (un id ajeno → 404)."""

import logging
import os
from urllib.parse import quote

from django.db import transaction
from django.http import HttpResponse
from rest_framework import generics, serializers, status
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from core.models import record
from core.views import in_package_conflict

from . import crypto
from .models import Document
from .validation import KINDS, LimitedUploadHandler, RejectedFile, check, clean_filename, too_large_message
from . import repositories

logger = logging.getLogger(__name__)

KEY_UNAVAILABLE = {
    "error": "key_unavailable",
    "detail": "El servidor no tiene disponible la clave de cifrado. No se puede abrir ni guardar ningún documento "
    "hasta que se restaure el llavero.",
}
INTEGRITY = {
    "error": "integrity_error",
    "detail": "El documento guardado está dañado o ha sido modificado, así que no se entrega. No se ha enviado ningún "
    "contenido parcial.",
}


class DocumentSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = Document
        fields = ["id", "title", "description", "original_name", "kind", "kind_label", "size", "created_at", "updated_at"]
        read_only_fields = ["id", "original_name", "kind", "kind_label", "size", "created_at", "updated_at"]

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Escribe un título.")
        return value


def aad_for(doc: Document) -> bytes:
    return crypto.associated_data("document", doc.pk, doc.owner_id, doc.version)


def write_atomic(path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


class OwnedDocumentsMixin:
    serializer_class = DocumentSerializer
    permission_classes = [IsAuthenticated, IsTitular]

    def get_queryset(self):
        return repositories.documents_of(self.request.user)


class DocumentListView(OwnedDocumentsMixin, generics.ListAPIView):
    parser_classes = [MultiPartParser]
    http_method_names = ["get", "post", "head", "options"]

    def dispatch(self, request, *args, **kwargs):
        # Límite de tamaño mientras llega la subida, antes de que Django la guarde entera.
        request.upload_handlers = [LimitedUploadHandler(request)]
        return super().dispatch(request, *args, **kwargs)

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            too_big = getattr(request._request, "legado_upload_too_large", False)
            message = too_large_message() if too_big else "Elige un archivo."
            return Response({"file": [message]}, status=status.HTTP_400_BAD_REQUEST)
        data = upload.read()
        try:
            name, kind = check(upload.name, data)
        except RejectedFile as exc:
            return Response({"file": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)

        title = str(request.data.get("title", "")).strip()[:120] or name.rsplit(".", 1)[0][:120] or name
        description = str(request.data.get("description", "")).strip()
        if len(description) > 1000:
            return Response({"description": ["Como mucho 1000 caracteres."]}, status=status.HTTP_400_BAD_REQUEST)

        doc = None
        try:
            with transaction.atomic():
                doc = repositories.create_document(
                    request.user,
                    title=title,
                    description=description,
                    original_name=name,
                    kind=kind,
                    size=len(data),
                    storage_name=Document.new_storage_name(),
                )
                blob = crypto.encrypt(data, aad_for(doc))
                write_atomic(doc.path, blob)
                doc.key_id = crypto.key_id_of(blob) or ""
                doc.save(update_fields=["key_id"])
                record("documento.subido", actor=request.user, target=doc)
        except crypto.KeyringError:
            logger.error("Subida rechazada: el llavero no está disponible.")
            if doc is not None:
                doc.path.unlink(missing_ok=True)
            return Response(KEY_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except Exception:
            if doc is not None:
                doc.path.unlink(missing_ok=True)
            raise
        return Response(DocumentSerializer(doc).data, status=status.HTTP_201_CREATED)


class DocumentDetailView(OwnedDocumentsMixin, generics.RetrieveUpdateDestroyAPIView):
    parser_classes = [JSONParser]
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def perform_update(self, serializer):
        with transaction.atomic():
            doc = serializer.save()
            record("documento.modificado", actor=self.request.user, target=doc)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.package_items.exists():
            return in_package_conflict(instance, "este documento")
        if instance.grant_items.exists():
            return Response(
                {"error": "delivered", "detail": "No se puede eliminar: este documento ya se ha entregado a un destinatario."},
                status=status.HTTP_409_CONFLICT,
            )
        self.perform_destroy(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def perform_destroy(self, instance):
        with transaction.atomic():
            record("documento.eliminado", actor=self.request.user, target=instance)
            path = instance.path
            instance.delete()
        path.unlink(missing_ok=True)  # tras confirmar el borrado en la base de datos


class DocumentDownloadView(OwnedDocumentsMixin, APIView):
    """Descifra y entrega el archivo original como descarga (nunca se muestra dentro de la app)."""

    http_method_names = ["get", "options"]

    def get(self, request, pk):
        doc = generics.get_object_or_404(self.get_queryset(), pk=pk)
        try:
            blob = doc.path.read_bytes()
            plaintext = crypto.decrypt(blob, aad_for(doc))
        except crypto.KeyringError:
            logger.error("Descarga rechazada: falta la clave del documento %s.", doc.pk)
            return Response(KEY_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except (crypto.IntegrityError, OSError):
            logger.error("Descarga rechazada: el documento %s no supera la comprobación de integridad.", doc.pk)
            return Response(INTEGRITY, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        record("documento.descargado", actor=request.user, target=doc)
        safe = clean_filename(doc.original_name) or f"documento.{doc.kind}"
        ascii_name = safe.encode("ascii", "replace").decode().replace("?", "_").replace('"', "_")
        response = HttpResponse(plaintext, content_type=KINDS[doc.kind].content_type)
        response["Content-Disposition"] = f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(safe)}"
        response["Content-Length"] = str(len(plaintext))
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response
