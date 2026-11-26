"""API de continuidad: titular, revisora y destinatario. Denegación por defecto y datos mínimos para cada rol."""

import logging
from urllib.parse import quote

from django.db.models import Count
from django.http import HttpResponse
from rest_framework import serializers, status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from accounts.throttles import IPScopedThrottle
from core.models import record
from documents import crypto
from documents.validation import KINDS, clean_filename
from documents.views import INTEGRITY, KEY_UNAVAILABLE, aad_for
from people.models import TrustedPerson

from . import clock, services
from .models import OPEN_STATES, ContinuityCase, GrantItem

logger = logging.getLogger(__name__)
S = ContinuityCase.State
REVIEW_STATES = [S.REVISION_PENDIENTE, S.REVISION_EN_CURSO, S.APROBACION_PRUEBA]


class IsRevisor(BasePermission):
    message = "Esta acción solo está disponible para la revisión."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == "revisor")


def iso(dt):
    return dt.isoformat() if dt else None


def case_for_owner(case: ContinuityCase) -> dict:
    return {
        "id": case.id,
        "state": case.state,
        "state_label": case.get_state_display(),
        "opened_at": iso(case.opened_at),
        "state_changed_at": iso(case.state_changed_at),
        "notices": [{"kind": n.kind, "seq": n.seq, "created_at": iso(n.created_at)} for n in case.notices.all()],
        "approved": case.state in (S.APROBACION_PRUEBA, S.ENTREGADO),
    }


# ---------------------------------------------------------------- titular

class IntervalSerializer(serializers.Serializer):
    interval_days = serializers.IntegerField(min_value=1, max_value=365)


class ContinuityView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "patch", "head", "options"]

    def body(self, request):
        plan = services.plan_for(request.user)
        open_case = services.open_case(request.user)
        history = ContinuityCase.objects.filter(owner=request.user).exclude(state__in=OPEN_STATES)[:10]
        return {
            "now": iso(clock.now()),
            "demo_clock": bool(clock.offset()),
            "interval_days": plan.interval_days,
            "last_confirmed_at": iso(plan.last_confirmed_at),
            "next_check_at": iso(plan.next_check_at),
            "open_case": case_for_owner(open_case) if open_case else None,
            "history": [case_for_owner(c) for c in history],
        }

    def get(self, request):
        return Response(self.body(request), headers={"Cache-Control": "no-store"})

    def patch(self, request):
        s = IntervalSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        services.set_interval(request.user, s.validated_data["interval_days"])
        record("continuidad.plazo_cambiado", actor=request.user)
        return Response(self.body(request))


class ConfirmView(ContinuityView):
    http_method_names = ["post", "options"]

    def post(self, request):
        _, cancelled = services.confirm_activity(request.user)
        body = self.body(request)
        body["cancelled_case"] = cancelled.id if cancelled else None
        return Response(body)


# ---------------------------------------------------------------- revisora

class EvidenceSerializer(serializers.Serializer):
    evidence = serializers.CharField(max_length=2000)


def case_for_reviewer(case: ContinuityCase, me) -> dict:
    """Datos mínimos del caso: nada de inventario, documentos, mensajes ni destinatarios (SPEC §7, regla 4)."""
    return {
        "id": case.id,
        "owner_name": case.owner.display_name,
        "state": case.state,
        "state_label": case.get_state_display(),
        "opened_at": iso(case.opened_at),
        "notices_sent": case.notices_sent if hasattr(case, "notices_sent") else case.notices.count(),
        "last_confirmed_at": iso(getattr(getattr(case.owner, "checkin_plan", None), "last_confirmed_at", None)),
        "mine": case.reviewer_id == me.pk,
        "evidence": case.evidence if case.reviewer_id == me.pk else "",
    }


class ReviewListView(APIView):
    permission_classes = [IsAuthenticated, IsRevisor]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        me = request.user
        cases = (
            ContinuityCase.objects.filter(state__in=REVIEW_STATES)
            .select_related("owner", "owner__checkin_plan")
            .annotate(notices_sent=Count("notices"))
        )
        # Misma regla que services.reviewer_may_review, en una sola consulta para toda la lista:
        # ni el titular ni alguien que sea persona de confianza suya revisa su caso.
        linked_owners = set(TrustedPerson.objects.filter(linked_user=me).values_list("owner_id", flat=True))
        visible = [
            c for c in cases
            if me.role == "revisor" and c.owner_id != me.pk and c.owner_id not in linked_owners
            and (c.state == S.REVISION_PENDIENTE or c.reviewer_id == me.pk)
        ]
        return Response([case_for_reviewer(c, request.user) for c in visible], headers={"Cache-Control": "no-store"})


class ReviewActionView(APIView):
    permission_classes = [IsAuthenticated, IsRevisor]
    http_method_names = ["post", "options"]
    action = ""

    def post(self, request, pk):
        if not ContinuityCase.objects.filter(pk=pk, state__in=REVIEW_STATES).exists():
            return Response({"error": "not_found", "detail": "No existe."}, status=404)
        try:
            if self.action == "take":
                case = services.take(pk, request.user)
            elif self.action == "approve":
                s = EvidenceSerializer(data=request.data)
                s.is_valid(raise_exception=True)
                case = services.approve(pk, request.user, s.validated_data["evidence"])
            else:
                case = services.reject(pk, request.user)
        except services.NotAllowed as exc:
            return Response({"error": "not_allowed", "detail": str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(case_for_reviewer(case, request.user))


# ---------------------------------------------------------------- destinatario

class CodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=40)


def grant_summary(g) -> dict:
    return {
        "id": g.id,
        "title": g.title,
        "owner_name": g.owner.display_name,
        "delivered_at": iso(g.created_at),
        "unlocked": g.unlocked_at is not None,
    }


class ReceivedListView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        grants = services.active_grants_for(request.user).select_related("owner")
        return Response([grant_summary(g) for g in grants], headers={"Cache-Control": "no-store"})


class ReceivedUnlockView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "delivery_code"
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        s = CodeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        try:
            grant = services.unlock(pk, request.user, s.validated_data["code"])
        except services.NotAllowed as exc:
            return Response({"error": "invalid_code", "detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        return Response(grant_summary(grant))


def unlocked_grant(request, pk):
    return services.active_grants_for(request.user).filter(pk=pk, unlocked_at__isnull=False).select_related("owner").first()


class ReceivedDetailView(APIView):
    """Solo lo fijado al entregar, y solo tras abrir con el código."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request, pk):
        grant = unlocked_grant(request, pk)
        if grant is None:
            return Response({"error": "not_found", "detail": "No existe o aún no lo has abierto con tu código."}, status=404)
        try:
            message = crypto.decrypt(bytes(grant.message_blob), services.grant_message_aad(grant)).decode() if grant.message_blob else ""
        except crypto.KeyringError:
            return Response(KEY_UNAVAILABLE, status=503)
        except crypto.IntegrityError:
            return Response(INTEGRITY, status=500)
        items = list(grant.items.all())
        secret = getattr(grant, "secret", None)
        return Response(
            {
                **grant_summary(grant),
                "message": message,
                "secret": None
                if secret is None
                else {
                    "label": secret.label,
                    "state": "caducada" if secret.state == "disponible" and secret.expires_at and secret.expires_at <= clock.now() else secret.state,
                    "expires_at": iso(secret.expires_at),
                },
                "documents": [{"id": i.document_id, "title": i.name, "kind_label": i.category_label} for i in items if i.document_id],
                "instructions": [
                    {"name": i.name, "category_label": i.category_label, "action_label": i.action_label, "instructions": i.instructions}
                    for i in items
                    if not i.document_id
                ],
            },
            headers={"Cache-Control": "no-store"},
        )


class ReceivedDocumentView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "options"]

    def get(self, request, pk, doc_pk):
        grant = unlocked_grant(request, pk)
        item = GrantItem.objects.filter(grant=grant, document_id=doc_pk).select_related("document").first() if grant else None
        if item is None:
            return Response({"error": "not_found", "detail": "No existe."}, status=404)
        doc = item.document
        if doc.version != item.document_version:
            return Response({"error": "not_found", "detail": "Esa versión del documento ya no está disponible."}, status=404)
        try:
            data = crypto.decrypt(doc.path.read_bytes(), aad_for(doc))
        except crypto.KeyringError:
            return Response(KEY_UNAVAILABLE, status=503)
        except (crypto.IntegrityError, OSError):
            return Response(INTEGRITY, status=500)
        record("entrega.documento_descargado", actor=request.user, target=doc)
        record("entrega.documento_descargado_por_destinatario", actor=request.user, target=doc, owner=grant.owner)
        safe = clean_filename(doc.original_name) or f"documento.{doc.kind}"
        ascii_name = safe.encode("ascii", "replace").decode().replace("?", "_").replace('"', "_")
        response = HttpResponse(data, content_type=KINDS[doc.kind].content_type)
        response["Content-Disposition"] = f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(safe)}"
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response


class ReceivedSecretView(APIView):
    """Muestra la nota de un solo uso y la borra del servidor en ese mismo momento."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        try:
            label, text = services.reveal_secret(pk, request.user)
        except services.NotAllowed:
            return Response({"error": "not_found", "detail": "No existe."}, status=404)
        except services.SecretGone as exc:
            return Response({"error": "gone", "detail": str(exc)}, status=410)
        except crypto.KeyringError:
            return Response(KEY_UNAVAILABLE, status=503)
        except crypto.IntegrityError:
            return Response(INTEGRITY, status=500)
        return Response({"label": label, "text": text}, headers={"Cache-Control": "no-store"})
