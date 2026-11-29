"""Errores de la API en un único formato (SPEC §13.1, manual «Tu primer endpoint REST», bloque 6):

    { "error": "Texto para la persona", "code": "identificador", "fields": { "campo": ["mensaje"] } }

- `error`: siempre un texto comprensible, sin detalles internos (un 500 nunca lleva el mensaje de la excepción).
- `code`: identificador estable para que la app decida (por ejemplo `mfa_expired`, `invalid_credentials`).
- `fields`: solo en errores de validación (400), con los mensajes por campo.

Se aplica en dos sitios para que ninguna ruta se lo salte: el manejador de excepciones de DRF y
`ErrorFormatMiddleware`, que normaliza también las respuestas de error que construyen las vistas a mano.
"""

import json

from django.http import JsonResponse
from rest_framework.views import exception_handler

# Mensajes exactos del SPEC para los errores genéricos de DRF
GENERIC = {
    "not_authenticated": (401, "Inicia sesión para continuar."),
    "authentication_failed": (401, "Inicia sesión para continuar."),
    "permission_denied": (403, "No tienes permiso para esta acción."),
    "not_found": (404, "No encontrado."),
    "throttled": (429, "Demasiados intentos seguidos. Espera un poco y vuelve a probar."),
}
BY_STATUS = {
    400: ("validation", "Revisa los campos marcados."),
    401: ("not_authenticated", "Inicia sesión para continuar."),
    403: ("permission_denied", "No tienes permiso para esta acción."),
    404: ("not_found", "No encontrado."),
    405: ("method_not_allowed", "Esta acción no está permitida aquí."),
    409: ("conflict", "No se puede hacer en el estado actual."),
    410: ("gone", "Ya no está disponible."),
    415: ("unsupported_media_type", "Formato de datos no admitido."),
    429: ("throttled", "Demasiados intentos seguidos. Espera un poco y vuelve a probar."),
    500: ("server_error", "Error interno del servidor."),
    503: ("unavailable", "El servicio no está disponible en este momento."),
}


def _as_messages(value) -> list[str]:
    if isinstance(value, (list, tuple)):
        return [str(v) for v in value if isinstance(v, (str, int, float)) or hasattr(v, "__str__")][:5]
    return [str(value)]


def normalize(data, status: int) -> dict:
    """Convierte cualquier cuerpo de error al formato único. Idempotente."""
    default_code, default_text = BY_STATUS.get(status, ("error", "No se ha podido completar."))
    if isinstance(data, dict):
        error, code, detail = data.get("error"), data.get("code"), data.get("detail")
        if isinstance(error, str) and isinstance(code, str) and not isinstance(detail, str):
            return {k: v for k, v in data.items() if k in ("error", "code", "fields")}  # ya normalizado
        if isinstance(error, str) and isinstance(detail, str):  # antiguo {error: código, detail: texto}
            return {"error": detail, "code": error}
        if isinstance(detail, str):  # {detail: texto} de DRF
            dcode = getattr(detail, "code", None) or default_code
            text = GENERIC.get(dcode, (status, detail))[1] if dcode in GENERIC else str(detail)
            return {"error": text, "code": dcode}
        fields = {k: _as_messages(v) for k, v in data.items() if k not in ("error", "detail")}
        if "non_field_errors" in fields and len(fields) == 1:
            return {"error": fields["non_field_errors"][0], "code": default_code, "fields": fields}
        return {"error": default_text if status == 400 else (error if isinstance(error, str) else default_text), "code": default_code, "fields": fields}
    if isinstance(data, list):
        return {"error": str(data[0]) if data else default_text, "code": default_code, "fields": {"non_field_errors": _as_messages(data)}}
    return {"error": default_text, "code": default_code}


def json_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None
    data = response.data
    if isinstance(data, dict) and "detail" in data and len(data) == 1:
        code = getattr(data["detail"], "code", None) or getattr(exc, "default_code", None)
        status_code = response.status_code
        if code in GENERIC:
            response.data = {"error": GENERIC[code][1], "code": code}
        else:
            response.data = {"error": str(data["detail"]), "code": code or BY_STATUS.get(status_code, ("error",))[0]}
    else:
        response.data = normalize(data, response.status_code)
    return response


class ErrorFormatMiddleware:
    """Normaliza los errores JSON de la API que las vistas construyen a mano. Nunca cambia respuestas correctas."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if (
            request.path.startswith("/api/")
            and request.path != "/api/v1/health/"  # formato propio: {status, database, …}
            and response.status_code >= 400
            and "application/json" in response.get("Content-Type", "")
            and not getattr(response, "streaming", False)
        ):
            try:
                data = json.loads(response.content or b"{}")
            except ValueError:
                return response
            normalized = normalize(data, response.status_code)
            if normalized != data:
                response.content = json.dumps(normalized, ensure_ascii=False).encode("utf-8")
                if response.has_header("Content-Length"):
                    response["Content-Length"] = str(len(response.content))
        return response


def not_found(request, exception=None):
    return JsonResponse({"error": "No encontrado.", "code": "not_found"}, status=404)


def server_error(request):
    return JsonResponse({"error": "Error interno del servidor.", "code": "server_error"}, status=500)
