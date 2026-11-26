"""Comprobaciones del sistema propias de Legado Digital."""

from django.conf import settings
from django.core.checks import Error, Tags, register


@register(Tags.security, deploy=True)
def demo_mode_disabled_in_deploy(app_configs, **kwargs):
    """`manage.py check --deploy` falla si el reloj de demostración está activo."""
    if getattr(settings, "DEMO_MODE", False):
        return [
            Error(
                "DEMO_MODE está activo. Permite manipular el tiempo y nunca debe usarse en publicación.",
                hint="Quita DEMO_MODE o ponlo a false en el entorno de publicación.",
                id="legado.E001",
            )
        ]
    return []
