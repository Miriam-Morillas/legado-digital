"""API de la segunda etapa. Solo lectura y solo para quien corresponde (D01-D03)."""

from django.http import HttpResponse
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from continuity import services as continuity
from core.models import record
from documents import crypto
from documents.views import INTEGRITY, KEY_UNAVAILABLE
from people.models import TrustedPerson

from . import services


class PreviewView(APIView):
    """D01: lo que recibiría una persona. Sin concesiones, sin mensajes, sin cambios de estado."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request, person_pk):
        person = get_object_or_404(TrustedPerson.objects.filter(owner=request.user), pk=person_pk)
        try:
            body = services.projection(request.user, person)
        except crypto.KeyringError:
            return Response(KEY_UNAVAILABLE, status=503)
        except crypto.IntegrityError:
            return Response(INTEGRITY, status=500)
        return Response(body, headers={"Cache-Control": "no-store"})


class ReadinessView(APIView):
    """D02: asuntos pendientes del plan."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        issues = services.readiness(request.user)
        return Response({"review_days": services.review_days(), "issues": issues}, headers={"Cache-Control": "no-store"})


def html_file(content: str, name: str) -> HttpResponse:
    r = HttpResponse(content.encode("utf-8"), content_type="text/html; charset=utf-8")
    r["Content-Disposition"] = f'attachment; filename="{name}"'
    r["Cache-Control"] = "no-store"
    r["X-Content-Type-Options"] = "nosniff"
    r["Content-Security-Policy"] = "sandbox; default-src 'none'"
    return r


class OwnerGuideView(APIView):
    """D03: guía portable del titular (HTML autocontenido)."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "options"]

    def get(self, request):
        record("guia.generada", actor=request.user)
        return html_file(services.owner_guide(request.user), "legado-digital-guia.html")


class RecipientGuideView(APIView):
    """D03: guía del destinatario, solo de su paquete ya entregado y abierto con el código."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "options"]

    def get(self, request, pk):
        grant = continuity.active_grants_for(request.user).filter(pk=pk, unlocked_at__isnull=False).select_related("owner", "recipient").first()
        if grant is None:
            return Response({"error": "not_found", "detail": "No existe o aún no se te ha entregado."}, status=404)
        try:
            content = services.recipient_guide(grant)
        except crypto.KeyringError:
            return Response(KEY_UNAVAILABLE, status=503)
        except crypto.IntegrityError:
            return Response(INTEGRITY, status=500)
        record("guia.generada_destinatario", actor=request.user, target=grant)
        return html_file(content, "legado-digital-guia-paquete.html")
