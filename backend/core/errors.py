"""Errores en JSON y sin detalles internos (SECURITY.md: errores sin secretos)."""

from django.http import JsonResponse
from rest_framework.views import exception_handler


def json_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is not None and isinstance(response.data, dict) and "detail" in response.data:
        response.data = {"error": getattr(exc, "default_code", "error"), "detail": str(response.data["detail"])}
    return response


def not_found(request, exception=None):
    return JsonResponse({"error": "not_found", "detail": "No existe."}, status=404)


def server_error(request):
    return JsonResponse({"error": "server_error", "detail": "Error interno del servidor."}, status=500)
