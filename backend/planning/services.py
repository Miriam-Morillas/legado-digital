"""Segunda etapa (SPEC §11): ensayo privado (D01), revisión de preparación (D02) y guía portable (D03).

Todo es de solo lectura: nada de esto crea concesiones, envía mensajes, cambia invitaciones ni toca entregas.
"""

from __future__ import annotations

import html
from datetime import timedelta

from django.conf import settings

from continuity import clock
from inventory.models import InventoryItem
from packages.models import Package
from packages.serializers import read_message
from people.models import TrustedPerson

GUIDE_VERSION = 1


# ---------------------------------------------------------------- D01: ensayo privado

def projection(owner, person: TrustedPerson) -> dict:
    """Lo que recibiría `person` si hoy se aprobara una entrega: sus paquetes, mensajes e instrucciones."""
    packages = Package.objects.filter(owner=owner, recipient=person).prefetch_related("items__document", "items__inventory_item")
    out = []
    for p in packages:
        items = list(p.items.all())
        out.append({
            "title": p.title,
            "message": read_message(p),
            "secret_label": p.secret.label if hasattr(p, "secret") else None,
            "documents": [{"id": i.document.id, "title": i.document.title, "kind_label": i.document.get_kind_display()} for i in items if i.document_id],
            "instructions": [
                {"name": i.inventory_item.name, "action_label": i.inventory_item.get_action_display(), "instructions": i.inventory_item.instructions}
                for i in items
                if i.inventory_item_id
            ],
        })
    would_receive = person.can_receive and person.status == "aceptada"
    return {
        "person": {"id": person.id, "name": person.name, "status": person.status, "status_label": person.get_status_display()},
        "would_receive_now": would_receive,
        "reason": None if would_receive else (
            "No tiene marcado «Puede recibir paquetes»." if not person.can_receive else "Todavía no ha aceptado tu invitación."
        ),
        "packages": out,
    }


# ---------------------------------------------------------------- D02: revisión de preparación

def review_days() -> int:
    return settings.READINESS_REVIEW_DAYS


def readiness(owner) -> list[dict]:
    """Asuntos pendientes calculados con reglas deterministas sobre campos estructurados. Sin IA ni porcentajes."""
    issues = []
    now = clock.now().date()
    limit = now - timedelta(days=review_days())
    for item in InventoryItem.objects.filter(owner=owner).order_by("name", "id"):
        problems = []
        if not item.instructions.strip():
            problems.append("no tiene instrucciones")
        if item.action == "sin_decidir":
            problems.append("no tiene una acción prevista")
        if problems:
            issues.append({
                "rule": "elemento_incompleto",
                "target": {"type": "inventory", "id": item.id, "name": item.name},
                "message": f"«{item.name}» " + " y ".join(problems) + ".",
                "action": "Completa el elemento en «Mi legado».",
            })
        if item.instructions.strip() and (item.last_reviewed_on is None or item.last_reviewed_on < limit):
            when = "nunca se ha revisado" if item.last_reviewed_on is None else f"se revisó por última vez el {item.last_reviewed_on:%d/%m/%Y}"
            issues.append({
                "rule": "revision_antigua",
                "target": {"type": "inventory", "id": item.id, "name": item.name},
                "message": f"Las instrucciones de «{item.name}» {when} (se recomienda cada {review_days()} días).",
                "action": "Revísalas y actualiza la fecha de revisión.",
            })
    for p in Package.objects.filter(owner=owner).select_related("recipient").order_by("title", "id"):
        if p.recipient is None:
            issues.append({
                "rule": "paquete_sin_destinatario",
                "target": {"type": "package", "id": p.id, "name": p.title},
                "message": f"El paquete «{p.title}» no tiene destinatario.",
                "action": "Elige a quién va dirigido en «Mi legado» → «Paquetes».",
            })
        elif p.recipient.status != "aceptada":
            issues.append({
                "rule": "destinatario_sin_aceptar",
                "target": {"type": "package", "id": p.id, "name": p.title},
                "message": f"{p.recipient.name}, destinatario de «{p.title}», no ha aceptado tu invitación ({p.recipient.get_status_display().lower()}).",
                "action": "Envíale o reenvíale la invitación en «Personas de confianza».",
            })
    # Un documento seleccionado que ya no existe es imposible: la base de datos lo impide (on_delete=PROTECT).
    return issues


# ---------------------------------------------------------------- D03: guía portable

CSS = """
body{font:16px/1.6 system-ui,'Segoe UI',Roboto,Arial,sans-serif;color:#17324D;background:#F7F3EC;margin:0}
main{max-width:46rem;margin:2rem auto;padding:0 1rem}
h1,h2{font-family:Georgia,'Times New Roman',serif}
.card{background:#FFFDF9;border:1px solid #E3DACB;border-radius:12px;padding:1rem 1.25rem;margin:1rem 0}
.note{border-left:6px solid #A5543B}
.muted{color:#4A5B6D}
blockquote{margin:0;padding:.6rem 1rem;background:#F7F3EC;border-left:4px solid #C87960;white-space:pre-line}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #E3DACB;padding:.35rem;text-align:left;vertical-align:top}
@media print{body{background:#fff}.card{break-inside:avoid}}
"""


def _e(value) -> str:
    return html.escape(str(value or ""), quote=True)


def _page(title: str, body: str) -> str:
    return (
        "<!doctype html>\n<html lang=\"es\">\n<head>\n<meta charset=\"utf-8\">\n"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n"
        # Autocontenida: sin scripts ni recursos externos; se abre sin conexión.
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">\n"
        f"<title>{_e(title)}</title>\n<style>{CSS}</style>\n</head>\n<body>\n<main>\n{body}\n</main>\n</body>\n</html>\n"
    )


def _header(title: str, scope: str) -> str:
    now = clock.now()
    return (
        f"<h1>{_e(title)}</h1>\n"
        f"<p class=\"muted\">Legado Digital · guía portable · versión {GUIDE_VERSION} · generada el {now:%d/%m/%Y %H:%M}</p>\n"
        f"<div class=\"card note\"><p><strong>Alcance de esta copia.</strong> {scope}</p>"
        "<p>Es una guía para orientar: no es un testamento, ni un certificado, ni da acceso a cuentas de otras personas. "
        "Demo con datos ficticios.</p></div>\n"
    )


def owner_guide(owner, document_ids: set[int] | None = None) -> str:
    items = InventoryItem.objects.filter(owner=owner).order_by("category", "name")
    people = TrustedPerson.objects.filter(owner=owner).order_by("name")
    packages = Package.objects.filter(owner=owner).select_related("recipient").prefetch_related("items__document", "items__inventory_item")
    body = [_header(f"Plan de continuidad digital de {owner.display_name}", "El plan completo de su titular. Contiene datos personales: guárdala en un lugar seguro.")]
    body.append("<h2>Personas de confianza</h2><table><tr><th>Nombre</th><th>Relación</th><th>Estado</th><th>Puede recibir</th></tr>")
    for p in people:
        body.append(f"<tr><td>{_e(p.name)}</td><td>{_e(p.relationship)}</td><td>{_e(p.get_status_display())}</td><td>{'Sí' if p.can_receive else 'No'}</td></tr>")
    body.append("</table>")
    body.append("<h2>Instrucciones personales</h2><p class=\"muted\">Lo que el titular quiere que se haga con cada elemento.</p>")
    for i in items:
        body.append(
            f"<div class=\"card\"><h3>{_e(i.name)}</h3><p class=\"muted\">{_e(i.get_category_display())} · "
            f"Acción prevista: <strong>{_e(i.get_action_display())}</strong>"
            f"{' · Responsable: ' + _e(i.responsible) if i.responsible else ''}</p>"
            f"{'<p>' + _e(i.instructions) + '</p>' if i.instructions else ''}"
            f"{'<p class=muted>Acceso: ' + _e(i.access_hint) + '</p>' if i.access_hint else ''}</div>"
        )
    body.append("<h2>Trámites externos</h2><p>Para cerrar o conservar cuentas, cada servicio tiene su propio procedimiento "
                "(normalmente piden un certificado de defunción y acreditar el parentesco). Esta guía no los realiza.</p><ul>")
    for i in items.filter(action__in=["solicitar_cierre", "conservar"]):
        body.append(f"<li>{_e(i.get_action_display())}: {_e(i.name)}{' (' + _e(i.service_url) + ')' if i.service_url else ''}</li>")
    body.append("</ul><h2>Paquetes preparados</h2>")
    for p in packages:
        docs = [i.document for i in p.items.all() if i.document_id and (document_ids is None or i.document_id in document_ids)]
        body.append(
            f"<div class=\"card\"><h3>{_e(p.title)}</h3><p class=\"muted\">Para: {_e(p.recipient.name) if p.recipient else 'sin destinatario'}</p>"
            + ("<ul>" + "".join(f"<li>Documento: {_e(d.title)} ({_e(d.get_kind_display())})</li>" for d in docs) + "</ul>" if docs else "")
            + "</div>"
        )
    pending = readiness(owner)
    body.append("<h2>Tareas pendientes del plan</h2>")
    body.append("<ul>" + "".join(f"<li>{_e(x['message'])} {_e(x['action'])}</li>" for x in pending) + "</ul>" if pending else "<p>Ninguna.</p>")
    return _page(f"Guía de {owner.display_name}", "\n".join(body))


def recipient_guide(grant) -> str:
    """Solo lo que se entregó a ese destinatario, con la selección fijada. Sin la nota de un solo uso."""
    from continuity.services import grant_message_aad
    from documents import crypto

    message = crypto.decrypt(bytes(grant.message_blob), grant_message_aad(grant)).decode() if grant.message_blob else ""
    items = list(grant.items.all())
    body = [_header(f"«{grant.title}», de {grant.owner.display_name}",
                    f"Solo el paquete entregado a {grant.recipient.display_name} el {grant.created_at:%d/%m/%Y}. "
                    "No incluye nada de otros destinatarios ni la nota de un solo uso.")]
    if message:
        body.append(f"<h2>Mensaje</h2><blockquote>{_e(message)}</blockquote>")
    docs = [i for i in items if i.document_id]
    if docs:
        body.append("<h2>Documentos</h2><ul>" + "".join(f"<li>{_e(i.name)} ({_e(i.category_label)}) — descárgalo en la app</li>" for i in docs) + "</ul>")
    instr = [i for i in items if not i.document_id]
    if instr:
        body.append("<h2>Instrucciones personales</h2>")
        for i in instr:
            body.append(f"<div class=\"card\"><h3>{_e(i.name)}</h3><p class=\"muted\">{_e(i.category_label)} · {_e(i.action_label)}</p>"
                        f"{'<p>' + _e(i.instructions) + '</p>' if i.instructions else ''}</div>")
        body.append("<h2>Trámites externos</h2><p>Cada servicio tiene su propio procedimiento para cerrar o conservar una cuenta. "
                    "Esta guía no da acceso a ellas ni realiza los trámites.</p>")
    return _page(f"Guía: {grant.title}", "\n".join(body))
