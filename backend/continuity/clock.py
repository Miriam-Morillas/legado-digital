"""Reloj de demostración (SPEC T-04). Todo el dominio de continuidad pide la hora aquí, nunca a timezone.now().

Con DEMO_MODE=false el desplazamiento no existe: now() es la hora real. Con DEMO_MODE=true se puede adelantar con
`python manage.py demo_clock --advance-days N` para recorrer la simulación sin esperar días. `check --deploy` falla
si DEMO_MODE está activo (core/checks.py).
"""

from datetime import timedelta

from django.conf import settings
from django.utils import timezone


def offset() -> timedelta:
    if not settings.DEMO_MODE:
        return timedelta(0)
    from .models import DemoClock

    row = DemoClock.objects.filter(pk=1).first()
    return timedelta(seconds=row.offset_seconds) if row else timedelta(0)


def now():
    return timezone.now() + offset()


def advance(days: float = 0, hours: float = 0) -> timedelta:
    if not settings.DEMO_MODE:
        raise PermissionError("El reloj solo se puede mover con DEMO_MODE=true.")
    from .models import DemoClock

    row, _ = DemoClock.objects.get_or_create(pk=1)
    row.offset_seconds += int(timedelta(days=days, hours=hours).total_seconds())
    row.save(update_fields=["offset_seconds"])
    return timedelta(seconds=row.offset_seconds)


def reset() -> None:
    from .models import DemoClock

    DemoClock.objects.filter(pk=1).update(offset_seconds=0)
