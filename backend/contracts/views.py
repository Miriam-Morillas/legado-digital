"""API de modalidades (titular) y de aseguradora (representante). Denegación por defecto (SPEC §8, M15, M16)."""

import hashlib
import secrets
from datetime import timedelta

from django.db import IntegrityError, transaction
from rest_framework import serializers, status
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from accounts.throttles import IPScopedThrottle
from continuity import clock
from core.models import record

from .models import InsurerMember, Policy, ServiceContract

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def hash_code(code: str) -> str:
    clean = "".join(ch for ch in (code or "").upper() if ch.isalnum())
    return hashlib.sha256(("legado-poliza:" + clean).encode()).hexdigest()


def iso(dt):
    return dt.isoformat() if dt else None


def contract_for(user) -> ServiceContract:
    contract, _ = ServiceContract.objects.get_or_create(holder=user)
    return refresh_status(contract)


def refresh_status(contract: ServiceContract) -> ServiceContract:
    """Pago vencido (simulado) → «pago pendiente». Nunca borra datos (M18)."""
    if contract.modality == "particular" and contract.paid_until and contract.paid_until <= clock.now() and contract.status == "activo":
        contract.status = ServiceContract.Status.PAGO_PENDIENTE
        contract.save(update_fields=["status"])
    return contract


def contract_body(c: ServiceContract) -> dict:
    return {
        "modality": c.modality,
        "modality_label": c.get_modality_display(),
        "status": c.status,
        "status_label": c.get_status_display(),
        "organization": c.organization.name if c.organization else None,
        "reference": c.policy.reference if hasattr(c, "policy") and c.policy else None,
        "activated_at": iso(c.activated_at),
        "paid_until": iso(c.paid_until),
        "simulated": True,
    }


# ---------------------------------------------------------------- titular

class CodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=40)


class MyContractView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return Response(contract_body(contract_for(request.user)), headers={"Cache-Control": "no-store"})


class SimulatePaymentView(APIView):
    """Pago anual **simulado** de la modalidad particular: no hay pasarela ni cobro."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["post", "options"]

    def post(self, request):
        c = contract_for(request.user)
        if c.modality != "particular":
            return Response({"error": "not_particular", "detail": "Tu servicio está incluido en una póliza: no hay nada que pagar."}, status=409)
        now = clock.now()
        start = c.paid_until if c.paid_until and c.paid_until > now else now
        c.paid_until = start + timedelta(days=365)
        c.status = ServiceContract.Status.ACTIVO
        c.activated_at = c.activated_at or now
        c.save(update_fields=["paid_until", "status", "activated_at"])
        record("servicio.pago_simulado", actor=request.user)
        return Response(contract_body(c))


class ActivatePolicyView(APIView):
    """El titular asocia su servicio a una póliza con el código que le dio su aseguradora."""

    permission_classes = [IsAuthenticated, IsTitular]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "invitation"
    http_method_names = ["post", "options"]

    def post(self, request):
        s = CodeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        with transaction.atomic():
            policy = Policy.objects.select_for_update().filter(code_hash=hash_code(s.validated_data["code"]), contract__isnull=True).first()
            if policy is None:
                return Response({"error": "invalid_code", "detail": "El código no es válido o ya se ha usado."}, status=404)
            c = contract_for(request.user)
            if hasattr(c, "policy") and c.policy:
                return Response({"error": "already", "detail": "Tu servicio ya está asociado a una póliza."}, status=409)
            c.modality, c.organization, c.status = "aseguradora", policy.organization, ServiceContract.Status.ACTIVO
            c.activated_at, c.paid_until = clock.now(), None
            c.save(update_fields=["modality", "organization", "status", "activated_at", "paid_until"])
            policy.contract = c
            policy.save(update_fields=["contract"])
            record("servicio.poliza_activada", actor=request.user)
        c.refresh_from_db()
        return Response(contract_body(c))


# ---------------------------------------------------------------- aseguradora

class IsInsurer(BasePermission):
    message = "Esta acción solo está disponible para representantes de aseguradoras."

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.role == "aseguradora" and hasattr(u, "insurer_membership"))


class PolicySerializer(serializers.Serializer):
    reference = serializers.RegexField(r"^[A-Za-z0-9-]{3,40}$", error_messages={"invalid": "Solo letras, números y guiones (3 a 40)."})


def policy_body(p: Policy) -> dict:
    """Información contractual mínima: referencia, estado y fechas. Ni nombre ni correo del titular, ni su legado."""
    c = p.contract
    return {
        "id": p.id,
        "reference": p.reference,
        "created_at": iso(p.created_at),
        "activated": c is not None,
        "status": c.status if c else "sin_activar",
        "status_label": c.get_status_display() if c else "Sin activar",
        "activated_at": iso(c.activated_at) if c else None,
    }


class InsurerPoliciesView(APIView):
    permission_classes = [IsAuthenticated, IsInsurer]
    http_method_names = ["get", "post", "head", "options"]

    def org(self, request):
        return request.user.insurer_membership.organization

    def get(self, request):
        org = self.org(request)
        policies = Policy.objects.filter(organization=org).select_related("contract")
        return Response({"organization": org.name, "policies": [policy_body(p) for p in policies]}, headers={"Cache-Control": "no-store"})

    def post(self, request):
        s = PolicySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        org = self.org(request)
        raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(12))
        code = "-".join(raw[i : i + 4] for i in range(0, 12, 4))
        try:
            with transaction.atomic():
                p = Policy.objects.create(organization=org, reference=s.validated_data["reference"].upper(), code_hash=hash_code(code), created_at=clock.now())
        except IntegrityError:
            return Response({"reference": ["Ya existe una póliza con esa referencia en tu organización."]}, status=status.HTTP_400_BAD_REQUEST)
        record("aseguradora.poliza_creada", actor=request.user, target=p)
        # El código se muestra una sola vez: la aseguradora se lo da a su cliente (en la demo, a mano).
        return Response({**policy_body(p), "activation_code": code}, status=201)
