import logging

from django.conf import settings
from django.db import DatabaseError, connection
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AuditEvent


def in_package_conflict(obj, what: str) -> Response:
    """409 cuando algo está en un paquete (on_delete=PROTECT): hay que quitarlo del paquete antes (SPEC T-05)."""
    titles = sorted({item.package.title for item in obj.package_items.select_related("package")})
    listed = ", ".join(f"«{t}»" for t in titles[:3]) + ("…" if len(titles) > 3 else "")
    return Response(
        {
            "error": "in_package",
            "detail": f"No se puede eliminar: {what} está en el paquete {listed}. Quítalo del paquete antes.",
        },
        status=409,
    )

logger = logging.getLogger(__name__)

SERVICE_NAME = "legado-digital-backend"
API_VERSION = 1


class HealthView(APIView):
    """Estado del servicio para la app de escritorio. Público y sin datos de usuario."""

    authentication_classes = []
    permission_classes = [AllowAny]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        database = "ok"
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except DatabaseError:
            # Sin detalles en la respuesta: pueden contener host, usuario o rutas.
            logger.warning("Comprobación de salud: la base de datos no responde.")
            database = "error"

        ok = database == "ok"
        body = {
            "status": "ok" if ok else "degraded",
            "service": SERVICE_NAME,
            "api_version": API_VERSION,
            "database": database,
            "demo_mode": settings.DEMO_MODE,
            "mode": settings.LEGADO_MODE,
        }
        return Response(body, status=200 if ok else 503, headers={"Cache-Control": "no-store"})


EVENT_LABELS = {
    "cuenta.creada": "Cuenta creada",
    "sesion.iniciada": "Sesión iniciada",
    "sesion.intento_fallido": "Intento de acceso con contraseña incorrecta",
    "sesion.mfa_solicitado": "Contraseña correcta; se pidió el código de verificación",
    "sesion.mfa_fallido": "Código de verificación incorrecto al entrar",
    "mfa.activada": "Verificación en dos pasos activada",
    "mfa.bloqueo": "Verificación en dos pasos bloqueada un rato por códigos incorrectos",
    "mfa.recuperacion_pedida": "Recuperación asistida de la verificación en dos pasos pedida",
    "mfa.recuperacion_cancelada": "Recuperación asistida cancelada",
    "mfa.recuperacion_aprobada": "Recuperación asistida aprobada por una persona revisora (simulación)",
    "mfa.recuperacion_rechazada": "Recuperación asistida no aprobada",
    "mfa.desactivada": "Verificación en dos pasos desactivada",
    "mfa.respaldo_usado": "Acceso con un código de respaldo",
    "mfa.respaldo_renovado": "Códigos de respaldo renovados",
    "mfa.contrasena_incorrecta": "Contraseña incorrecta al gestionar la verificación en dos pasos",
    "sesion.cerrada": "Sesión cerrada",
    "sesion.cerradas_todas": "Se cerraron todas las sesiones",
    "sesion.desbloqueo_fallido": "Intento de desbloquear la app con una contraseña incorrecta",
    "contrasena.recuperacion_pedida": "Se pidió un código para restablecer la contraseña",
    "contrasena.restablecida": "Contraseña restablecida",
    "contrasena.cambiada": "Contraseña cambiada desde la app",
    "contrasena.cambio_rechazado": "Intento de cambiar la contraseña con la actual incorrecta",
    "cuenta.nombre_cambiado": "Nombre visible cambiado",
    "cuenta.codigo_recuperacion_nuevo": "Se generó un código de recuperación nuevo",
    "contrasena.recuperada_con_codigo": "Contraseña cambiada con el código de recuperación",
    "contrasena.recuperacion_fallida": "Intento de recuperar la cuenta con un código incorrecto",
    "inventario.creado": "Elemento añadido a Mi legado",
    "inventario.modificado": "Elemento de Mi legado modificado",
    "inventario.eliminado": "Elemento de Mi legado eliminado",
    "persona.creada": "Persona de confianza añadida",
    "persona.modificada": "Persona de confianza modificada",
    "persona.eliminada": "Persona de confianza eliminada",
    "persona.invitada": "Invitación enviada a una persona de confianza",
    "persona.revocada": "Invitación o vínculo revocado",
    "invitacion.aceptada": "Una persona ha aceptado tu invitación",
    "invitacion.rechazada": "Una persona ha rechazado tu invitación",
    "invitacion.aceptada_por_mi": "Has aceptado una invitación como persona de confianza",
    "invitacion.rechazada_por_mi": "Has rechazado una invitación",
    "documento.subido": "Documento subido (guardado cifrado)",
    "documento.modificado": "Datos de un documento modificados",
    "documento.descargado": "Documento descargado",
    "documento.eliminado": "Documento eliminado",
    "paquete.creado": "Paquete preparado",
    "paquete.modificado": "Paquete modificado",
    "paquete.eliminado": "Paquete eliminado",
    "continuidad.confirmada": "Has confirmado que estás bien",
    "continuidad.plazo_cambiado": "Has cambiado el plazo de las comprobaciones",
    "continuidad.caso_abierto": "Ha vencido tu comprobación periódica",
    "continuidad.recordatorio": "Recordatorio de comprobación enviado (simulado)",
    "continuidad.aviso": "Aviso por falta de confirmación enviado (simulado)",
    "continuidad.a_revision": "Sin respuesta tras los avisos: el caso pasa a revisión (no se entrega nada)",
    "continuidad.cancelado": "El proceso se canceló porque confirmaste actividad",
    "continuidad.entregado": "Entrega de prueba hecha tras una aprobación (simulación)",
    "revision.tomada": "Has tomado un caso de revisión",
    "revision.tomada_por_revisora": "Una revisora ha tomado tu caso",
    "revision.aprobada": "Has aprobado un caso (simulación)",
    "revision.aprobada_por_revisora": "Una revisora ha aprobado tu caso (simulación)",
    "revision.rechazada": "Has rechazado un caso",
    "revision.rechazada_por_revisora": "Una revisora ha rechazado tu caso",
    "entrega.concedida": "Un destinatario ha recibido acceso a su paquete",
    "entrega.recibida": "Has recibido un paquete (necesitas el código de entrega)",
    "entrega.abierta": "Has abierto un paquete recibido",
    "entrega.abierta_por_destinatario": "Un destinatario ha abierto su paquete",
    "entrega.documento_descargado": "Has descargado un documento recibido",
    "entrega.documento_descargado_por_destinatario": "Un destinatario ha descargado un documento entregado",
    "entrega.nota_vista": "Has abierto una nota de un solo uso (ya se ha borrado)",
    "entrega.nota_vista_por_destinatario": "Un destinatario ha abierto la nota de un solo uso (ya se ha borrado)",
    "exportacion.descargada": "Has exportado tus datos (archivo sin cifrar)",
    "guia.generada": "Has generado tu guía portable",
    "guia.generada_destinatario": "Has generado la guía de un paquete recibido",
    "servicio.pago_simulado": "Pago anual simulado (sin cobro real)",
    "servicio.poliza_activada": "Servicio activado con la póliza de tu aseguradora",
    "aseguradora.poliza_creada": "Referencia de póliza creada",
}


class MyEventsView(APIView):
    """Historial de la propia cuenta, sin contenido: solo qué pasó y cuándo."""

    http_method_names = ["get", "head", "options"]

    def get(self, request):
        # Los 100 más recientes (la app lo indica); el historial completo va en la exportación.
        events = AuditEvent.objects.filter(owner=request.user)[:100]
        body = [
            {
                "id": e.id,
                "action": e.action,
                "label": EVENT_LABELS.get(e.action, e.action),
                "created_at": e.created_at.isoformat(),
            }
            for e in events
        ]
        return Response(body, headers={"Cache-Control": "no-store"})
