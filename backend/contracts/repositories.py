"""Repositorio de contratos y pólizas (capa de datos, SPEC §13.1).

El contrato se busca por titular; las pólizas, por organización (la aseguradora solo ve las suyas) o por el hash de
su código de activación (nunca por el código).
"""

from .models import Policy, ServiceContract


def contract_of(holder) -> ServiceContract:
    contract, _ = ServiceContract.objects.get_or_create(holder=holder)
    return contract


def free_policy_by_code_hash(code_hash: str, *, lock: bool = False) -> Policy | None:
    """Póliza aún sin contrato con ese código. Con `lock`, bloqueada para activarla una sola vez."""
    qs = Policy.objects.select_for_update() if lock else Policy.objects
    return qs.filter(code_hash=code_hash, contract__isnull=True).first()


def policies_of(organization):
    return Policy.objects.filter(organization=organization).select_related("contract")


def create_policy(organization, reference: str, code_hash: str, created_at) -> Policy:
    return Policy.objects.create(organization=organization, reference=reference, code_hash=code_hash, created_at=created_at)
