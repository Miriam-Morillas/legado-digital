"""Exportación del titular (M17, SPEC §10): un ZIP con sus datos en JSON y sus documentos originales.

- Solo el titular y solo lo suyo. Nada de otras cuentas, salvo los nombres y correos que él mismo escribió para sus
  personas de confianza.
- Sin secretos del servidor: ni claves, ni tokens, ni hashes de contraseñas, ni `.env`, ni nombres internos de archivos.
- La nota de un solo uso no se exporta: ni su titular puede volver a leerla.
- Los documentos y mensajes van **sin cifrar** (se avisa en LEEME.txt y en la app).
- Si algún documento no se puede descifrar, no se entrega un ZIP a medias.
"""

import io
import json
import logging
import zipfile

from django.http import HttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from accounts.throttles import IPScopedThrottle
from continuity import clock
from continuity.models import CheckinPlan, ContinuityCase
from contracts.views import contract_body, contract_for
from core.models import AuditEvent, record
from core.views import EVENT_LABELS
from documents import crypto
from documents.models import Document
from documents.validation import clean_filename
from documents.views import INTEGRITY, KEY_UNAVAILABLE, aad_for
from inventory.models import InventoryItem
from packages.models import Package
from packages.serializers import read_message
from people.models import TrustedPerson

logger = logging.getLogger(__name__)

README = """LEGADO DIGITAL — EXPORTACIÓN DE TUS DATOS (demo con datos ficticios)

Fecha de la exportación: {date}

Qué contiene
  datos.json       Tu cuenta (nombre y correo), tu inventario («Mi legado»), tus personas de confianza,
                   tus paquetes con sus mensajes, la lista de tus documentos, tus comprobaciones de
                   actividad, tu modalidad de servicio y tu historial (sin contenido).
  documentos/      Tus documentos originales, tal como los subiste.

IMPORTANTE: este archivo NO está cifrado.
  Los documentos y los mensajes van en claro. Guárdalo en un lugar seguro (por ejemplo, un disco
  cifrado) y bórralo cuando ya no lo necesites.

Qué NO contiene
  - Contraseñas, tokens de sesión ni claves de cifrado del servidor.
  - Datos de otras cuentas (de tus personas de confianza solo va lo que tú escribiste).
  - El contenido de las notas de un solo uso: ni tú puedes volver a leerlas.

Esta exportación no es un documento con validez jurídica ni sustituye un testamento.
"""


def iso(dt):
    return dt.isoformat() if dt else None


class ExportView(APIView):
    permission_classes = [IsAuthenticated, IsTitular]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "export"
    http_method_names = ["get", "options"]

    def get(self, request):
        user = request.user
        files = []
        try:
            docs = []
            for d in Document.objects.filter(owner=user).order_by("id"):
                data = crypto.decrypt(d.path.read_bytes(), aad_for(d))
                name = f"documentos/{d.id}-{clean_filename(d.original_name) or 'documento.' + d.kind}"
                files.append((name, data))
                docs.append({"id": d.id, "title": d.title, "description": d.description, "original_name": d.original_name,
                             "type": d.get_kind_display(), "size": d.size, "created_at": iso(d.created_at), "file": name})
            packages = []
            for p in Package.objects.filter(owner=user).select_related("recipient").prefetch_related("items"):
                packages.append({
                    "title": p.title,
                    "recipient": p.recipient.name if p.recipient else None,
                    "message": read_message(p),
                    "documents": [i.document_id for i in p.items.all() if i.document_id],
                    "inventory_items": [i.inventory_item_id for i in p.items.all() if i.inventory_item_id],
                    "one_time_note": {"label": p.secret.label, "content": "(no exportable)"} if hasattr(p, "secret") else None,
                })
        except crypto.KeyringError:
            logger.error("Exportación rechazada: el llavero no está disponible.")
            return Response(KEY_UNAVAILABLE, status=503)
        except (crypto.IntegrityError, OSError):
            logger.error("Exportación rechazada: un documento no supera la comprobación de integridad.")
            return Response(INTEGRITY, status=500)

        plan = CheckinPlan.objects.filter(owner=user).first()
        data = {
            "formato": "legado-digital-exportacion",
            "version": 1,
            "exportado_el": iso(clock.now()),
            "cuenta": {"nombre": user.display_name, "correo": user.email},
            "inventario": [
                {"id": i.id, "name": i.name, "category": i.get_category_display(), "service_url": i.service_url,
                 "instructions": i.instructions, "action": i.get_action_display(), "responsible": i.responsible,
                 "access_hint": i.access_hint, "last_reviewed_on": iso(i.last_reviewed_on)}
                for i in InventoryItem.objects.filter(owner=user).order_by("id")
            ],
            "personas_de_confianza": [
                {"name": p.name, "email": p.email, "relationship": p.relationship, "can_receive": p.can_receive,
                 "status": p.get_status_display()}
                for p in TrustedPerson.objects.filter(owner=user).order_by("id")
            ],
            "documentos": docs,
            "paquetes": packages,
            "comprobaciones": {
                "interval_days": plan.interval_days if plan else None,
                "last_confirmed_at": iso(plan.last_confirmed_at) if plan else None,
                "cases": [{"state": c.get_state_display(), "opened_at": iso(c.opened_at)} for c in ContinuityCase.objects.filter(owner=user)],
            },
            "servicio": contract_body(contract_for(user)),
            "historial": [
                {"fecha": iso(e.created_at), "accion": EVENT_LABELS.get(e.action, e.action)}
                for e in AuditEvent.objects.filter(owner=user).iterator()  # completo: es una copia de los datos propios
            ],
        }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("LEEME.txt", README.format(date=clock.now().strftime("%d/%m/%Y %H:%M")))
            z.writestr("datos.json", json.dumps(data, ensure_ascii=False, indent=2))
            for name, content in files:
                z.writestr(name, content)
        record("exportacion.descargada", actor=user)
        response = HttpResponse(buf.getvalue(), content_type="application/zip")
        stamp = clock.now().strftime("%Y%m%d")
        response["Content-Disposition"] = f'attachment; filename="legado-digital-exportacion-{stamp}.zip"'
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
