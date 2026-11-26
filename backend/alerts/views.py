"""API de avisos de INCIBE (E02). Contenido público: cualquier cuenta lo ve; la relevancia usa solo el inventario propio."""

from datetime import timedelta

from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.throttles import IPScopedThrottle
from inventory.models import InventoryItem

from . import feeds, services
from .models import Alert, FeedSync, Source

STALE_AFTER = timedelta(days=2)
LIMIT = 40


def iso(value):
    return value.isoformat() if value else None


def sources_state():
    states = {s.source: s for s in FeedSync.objects.all()}
    out = []
    now = timezone.now()
    for value, label in Source.choices:
        s = states.get(value)
        out.append(
            {
                "id": value,
                "label": label,
                "url": feeds.FEEDS[value],
                "last_attempt_at": iso(s.last_attempt_at) if s else None,
                "last_success_at": iso(s.last_success_at) if s else None,
                "last_error": s.last_error if s else "",
                # Una copia antigua no se presenta como actual (ROADMAP §INCIBE).
                "stale": not s or not s.last_success_at or now - s.last_success_at > STALE_AFTER,
            }
        )
    return out


class AlertListView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        source = request.query_params.get("source")
        alerts = Alert.objects.all()
        if source in Source.values:
            alerts = alerts.filter(source=source)
        alerts = list(alerts[:LIMIT])
        items = list(InventoryItem.objects.filter(owner=request.user)) if request.user.role == "titular" else []
        body = {
            "sources": sources_state(),
            "alerts": [
                {
                    "id": a.pk,
                    "source": a.source,
                    "source_label": a.get_source_display(),
                    "title": a.title,
                    "link": a.link,
                    "published_at": iso(a.published_at),
                    "identifier": a.identifier,
                    "affected": a.affected,
                    "summary": a.summary,
                    "solution": a.solution,
                    "relevance": services.relevance(a, items),
                }
                for a in alerts
            ],
        }
        return Response(body)


class AlertSyncView(APIView):
    """«Actualizar ahora»: lee los dos canales oficiales. Con límite de uso para no cargar a INCIBE."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "alerts_sync"
    http_method_names = ["post", "options"]

    def post(self, request):
        services.sync_all()
        return Response({"sources": sources_state()})
