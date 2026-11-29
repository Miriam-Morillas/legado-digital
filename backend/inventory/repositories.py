"""Repositorio del inventario (capa de datos, SPEC §13.1): el único sitio con consultas.

Toda consulta filtra por propietario dentro de la propia consulta: un elemento de otra cuenta no existe (404).
"""

from .models import InventoryItem


def items_of(owner):
    """Elementos de una cuenta, y solo de ella."""
    return InventoryItem.objects.filter(owner=owner)
