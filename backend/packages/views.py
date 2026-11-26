"""API de paquetes (M11). Solo el titular los ve y los cambia; el destinatario no tiene acceso antes de una entrega
aprobada (M14). Un id ajeno responde 404."""

import logging

from django.db import transaction
from django.db.models import Prefetch
from rest_framework import status
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from core.models import record
from documents import crypto
from documents.views import INTEGRITY, KEY_UNAVAILABLE

from .models import Package, PackageItem
from .serializers import PackageSerializer

logger = logging.getLogger(__name__)


class OwnedPackages(APIView):
    permission_classes = [IsAuthenticated, IsTitular]

    def queryset(self):
        return Package.objects.filter(owner=self.request.user).select_related("recipient")

    def crypto_error(self, exc):
        if isinstance(exc, crypto.KeyringError):
            logger.error("Paquete: el llavero no está disponible.")
            return Response(KEY_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        logger.error("Paquete: el mensaje no supera la comprobación de integridad.")
        return Response(INTEGRITY, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class PackageListView(OwnedPackages):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        ctx = {"request": request}
        # Una consulta para los paquetes (con destinatario y nota) y otra para todos sus elementos: no crece con la lista.
        items = Prefetch("items", queryset=PackageItem.objects.select_related("document", "inventory_item"))
        packages = self.queryset().select_related("secret").prefetch_related(items)
        return Response([PackageSerializer(p, context=ctx).data for p in packages])

    def post(self, request):
        serializer = PackageSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                package = serializer.save()
                record("paquete.creado", actor=request.user, target=package)
        except (crypto.KeyringError, crypto.IntegrityError) as exc:
            return self.crypto_error(exc)
        return Response(PackageSerializer(package, context={"request": request, "with_message": True}).data, status=201)


class PackageDetailView(OwnedPackages):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, pk):
        package = get_object_or_404(self.queryset(), pk=pk)
        try:
            return Response(PackageSerializer(package, context={"request": request, "with_message": True}).data)
        except (crypto.KeyringError, crypto.IntegrityError) as exc:
            return self.crypto_error(exc)

    def patch(self, request, pk):
        package = get_object_or_404(self.queryset(), pk=pk)
        serializer = PackageSerializer(package, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                package = serializer.save()
                record("paquete.modificado", actor=request.user, target=package)
            return Response(PackageSerializer(package, context={"request": request, "with_message": True}).data)
        except (crypto.KeyringError, crypto.IntegrityError) as exc:
            return self.crypto_error(exc)

    def delete(self, request, pk):
        package = get_object_or_404(self.queryset(), pk=pk)
        with transaction.atomic():
            record("paquete.eliminado", actor=request.user, target=package)
            package.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
