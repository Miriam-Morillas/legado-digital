"""Repositorio del historial (capa de datos, SPEC §13.1): eventos de una cuenta, filtrados por propietario."""

from .models import AuditEvent


def events_of(owner):
    """Historial de «Actividad» de una cuenta (más recientes primero, por el orden del modelo)."""
    return AuditEvent.objects.filter(owner=owner)
