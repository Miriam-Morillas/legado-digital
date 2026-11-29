"""Repositorio de paquetes (capa de datos, SPEC §13.1): el único sitio con consultas.

Toda consulta filtra por propietario dentro de la propia consulta: un paquete de otra cuenta no existe (404).
"""

from django.db.models import Prefetch

from .models import Package, PackageItem


def packages_of(owner):
    """Paquetes de una cuenta, con su destinatario."""
    return Package.objects.filter(owner=owner).select_related("recipient")


def packages_with_items(owner):
    """Para la lista: paquetes con nota y elementos en dos consultas, sin crecer con la lista (sin N+1)."""
    items = Prefetch("items", queryset=PackageItem.objects.select_related("document", "inventory_item"))
    return packages_of(owner).select_related("secret").prefetch_related(items)
