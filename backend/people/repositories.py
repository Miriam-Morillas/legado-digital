"""Repositorio de personas de confianza e invitaciones (capa de datos, SPEC §13.1): el único sitio con consultas.

Las personas se filtran por propietario dentro de la consulta. Las invitaciones se buscan por el hash del código
(nunca por el código) y la vista comprueba además que son para el correo de quien la usa.
"""

from .models import Invitation, TrustedPerson


def people_of(owner):
    """Personas de confianza de una cuenta, y solo de ella."""
    return TrustedPerson.objects.filter(owner=owner)


def create_invitation(person, code_hash: str, expires_at) -> Invitation:
    return Invitation.objects.create(person=person, code_hash=code_hash, expires_at=expires_at)


def invitation_by_code_hash(code_hash: str, *, lock: bool = False):
    qs = Invitation.objects.select_related("person", "person__owner")
    if lock:
        qs = qs.select_for_update(of=("self", "person"))
    return qs.filter(code_hash=code_hash).first()


def trusted_by(user):
    """Titulares que han elegido a esta cuenta como persona de confianza (invitaciones aceptadas)."""
    return TrustedPerson.objects.filter(linked_user=user, status=TrustedPerson.Status.ACEPTADA).select_related("owner")


def owners_linked_to(user) -> set[int]:
    """Titulares que tienen a esta cuenta como persona de confianza (cualquier estado): no puede revisar sus casos."""
    return set(TrustedPerson.objects.filter(linked_user=user).values_list("owner_id", flat=True))
