"""Repositorio de avisos de INCIBE (capa de datos, SPEC §13.1). Los avisos son públicos: no tienen propietario."""

from .models import Alert, FeedSync


def feed_states() -> dict:
    """Estado de la última sincronización de cada canal, por fuente."""
    return {s.source: s for s in FeedSync.objects.all()}


def all_alerts():
    return Alert.objects.all()
