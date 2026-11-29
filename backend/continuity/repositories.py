"""Repositorio de continuidad (capa de datos, SPEC §13.1): casos, planes y elementos de una entrega.

Los casos del titular se filtran por propietario dentro de la consulta. Los de revisión se filtran por estado y la
vista aplica después quién puede verlos (ni el titular ni sus personas de confianza).
"""

from django.db.models import Count

from .models import CheckinPlan, ContinuityCase, GrantItem


def closed_cases_of(owner, open_states, limit: int = 10):
    return ContinuityCase.objects.filter(owner=owner).exclude(state__in=open_states)[:limit]


def cases_of(owner):
    return ContinuityCase.objects.filter(owner=owner)


def plan_of(owner) -> CheckinPlan | None:
    return CheckinPlan.objects.filter(owner=owner).first()


def cases_in_review(states):
    return (
        ContinuityCase.objects.filter(state__in=states)
        .select_related("owner", "owner__checkin_plan")
        .annotate(notices_sent=Count("notices"))
    )


def case_in_review_exists(pk: int, states) -> bool:
    return ContinuityCase.objects.filter(pk=pk, state__in=states).exists()


def grant_document(grant, document_id: int) -> GrantItem | None:
    """Un documento de una entrega concreta (la entrega ya se ha comprobado que es de quien la pide)."""
    return GrantItem.objects.filter(grant=grant, document_id=document_id).select_related("document").first()
