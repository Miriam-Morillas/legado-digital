"""API del inventario. Cada consulta se limita a los elementos del titular que llama (denegación por defecto):
un identificador ajeno responde 404, igual que uno inexistente (SECURITY §3, IDOR)."""

from django.db import transaction
from django.db.models import Q
from rest_framework import generics
from rest_framework.permissions import IsAuthenticated

from accounts.permissions import IsTitular
from rest_framework.response import Response

from core.models import record
from core.views import in_package_conflict

from .models import Category, InventoryItem, PlannedAction
from .serializers import InventoryItemSerializer

MAX_RESULTS = 500


class OwnedItemsMixin:
    serializer_class = InventoryItemSerializer
    permission_classes = [IsAuthenticated, IsTitular]

    def get_queryset(self):
        return InventoryItem.objects.filter(owner=self.request.user)


class InventoryListView(OwnedItemsMixin, generics.ListCreateAPIView):
    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        q = params.get("q", "").strip()[:100]
        if q:
            qs = qs.filter(
                Q(name__icontains=q) | Q(service_url__icontains=q) | Q(instructions__icontains=q) | Q(responsible__icontains=q)
            )
        category = params.get("category", "")
        if category in Category.values:
            qs = qs.filter(category=category)
        action = params.get("action", "")
        if action in PlannedAction.values:
            qs = qs.filter(action=action)
        return qs[:MAX_RESULTS]

    def perform_create(self, serializer):
        with transaction.atomic():
            item = serializer.save(owner=self.request.user)
            record("inventario.creado", actor=self.request.user, target=item)


class InventoryDetailView(OwnedItemsMixin, generics.RetrieveUpdateDestroyAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def perform_update(self, serializer):
        with transaction.atomic():
            item = serializer.save()
            record("inventario.modificado", actor=self.request.user, target=item)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.package_items.exists():
            return in_package_conflict(instance, "este elemento")
        self.perform_destroy(instance)
        return Response(status=204)

    def perform_destroy(self, instance):
        with transaction.atomic():
            record("inventario.eliminado", actor=self.request.user, target=instance)
            instance.delete()
