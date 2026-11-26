"""Sincronización de los avisos de INCIBE y «relevancia posible» para el inventario de cada titular."""

import logging
import re
import unicodedata
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone

from . import feeds
from .models import Alert, FeedSync, Source

logger = logging.getLogger(__name__)
KEEP_PER_SOURCE = 100


def sync_source(source: str, data: bytes | None = None, opener=None) -> FeedSync:
    """Lee un canal (o los datos dados, para pruebas y modo sin conexión) y guarda los avisos nuevos sin duplicar."""
    state, _ = FeedSync.objects.get_or_create(source=source)
    state.last_attempt_at = timezone.now()
    try:
        raw = data if data is not None else feeds.fetch(source, **({"opener": opener} if opener else {}))
        parsed = feeds.parse(raw)
    except feeds.FeedError as exc:
        state.last_error = str(exc)[:200]
        state.save(update_fields=["last_attempt_at", "last_error"])
        logger.warning("Avisos de INCIBE (%s): %s", source, exc)
        return state
    with transaction.atomic():
        for a in parsed:
            Alert.objects.update_or_create(
                source=source,
                guid=a.guid,
                defaults={
                    "title": a.title,
                    "link": a.link,
                    "published_at": a.published_at,
                    "identifier": a.identifier,
                    "affected": a.affected,
                    "summary": a.summary,
                    "solution": a.solution,
                },
            )
        old = Alert.objects.filter(source=source).order_by("-published_at").values_list("pk", flat=True)[KEEP_PER_SOURCE:]
        Alert.objects.filter(pk__in=list(old)).delete()
        state.last_success_at = state.last_attempt_at
        state.last_error = ""
        state.items_seen = len(parsed)
        state.save()
    return state


def sync_all(opener=None) -> list[FeedSync]:
    return [sync_source(s, opener=opener) for s in Source.values]


# ---------------------------------------------------------------- relevancia posible
GENERIC = {"example", "localhost", "test", "www", "com", "app", "web", "mail", "cloud", "online"}


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def terms_for(item) -> set[str]:
    """Palabras con las que un aviso podría referirse a un elemento: su nombre completo y el dominio de su dirección."""
    terms = set()
    name = _fold(item.name).strip()
    if len(name) >= 4:
        terms.add(name)
    host = urlsplit(item.service_url or "").hostname or ""
    labels = [p for p in host.split(".") if p]
    if len(labels) >= 2:
        label = _fold(labels[-2])
        if len(label) >= 4 and label not in GENERIC and labels[-1] not in ("test", "example", "invalid", "localhost"):
            terms.add(label)
    return terms


def relevance(alert: Alert, items) -> list[dict]:
    """Elementos del inventario que el aviso menciona. Es una coincidencia de texto: «relevancia posible», no más."""
    haystack = _fold(f"{alert.title} {alert.affected}")
    hits = []
    for item in items:
        for term in sorted(terms_for(item)):
            if re.search(rf"(?<![\w]){re.escape(term)}(?![\w])", haystack):
                hits.append({"item_id": item.pk, "item_name": item.name, "term": term})
                break
    return hits
