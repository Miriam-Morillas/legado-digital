"""Repositorio de documentos (capa de datos, SPEC §13.1): el único sitio con consultas.

Toda consulta filtra por propietario dentro de la propia consulta: un documento de otra cuenta no existe (404).
"""

from .models import Document


def documents_of(owner):
    """Documentos de una cuenta, y solo de ella."""
    return Document.objects.filter(owner=owner)


def create_document(owner, **fields) -> Document:
    """Crea la ficha del documento (el contenido cifrado lo escribe la vista dentro de la misma transacción)."""
    return Document.objects.create(owner=owner, **fields)
