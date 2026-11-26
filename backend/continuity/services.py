"""Lógica de comprobaciones, avisos, revisión y entrega. La hora siempre viene de clock.now()."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction

from core.models import record
from documents import crypto
from packages.models import Package
from packages.serializers import read_message, read_secret
from people.models import TrustedPerson

from . import clock
from .models import OPEN_STATES, CheckinPlan, ContinuityCase, DeliveryCode, Grant, GrantItem, GrantSecret, Notice

S = ContinuityCase.State
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def cfg(name: str):
    return settings.CONTINUITY[name]


def days(n) -> timedelta:
    return timedelta(days=n)


# ---------------------------------------------------------------- titular

def plan_for(owner) -> CheckinPlan:
    now = clock.now()
    plan, _ = CheckinPlan.objects.get_or_create(
        owner=owner,
        defaults={"interval_days": cfg("INTERVAL_DAYS"), "last_confirmed_at": now, "next_check_at": now + days(cfg("INTERVAL_DAYS"))},
    )
    return plan


def open_case(owner) -> ContinuityCase | None:
    return ContinuityCase.objects.filter(owner=owner, state__in=OPEN_STATES).first()


@transaction.atomic
def confirm_activity(owner) -> tuple[CheckinPlan, ContinuityCase | None]:
    """«Estoy bien»: reinicia el plazo y cancela cualquier caso abierto (también una aprobación aún no entregada)."""
    now = clock.now()
    plan = plan_for(owner)
    plan = CheckinPlan.objects.select_for_update().get(pk=plan.pk)
    plan.last_confirmed_at = now
    plan.next_check_at = now + days(plan.interval_days)
    plan.save(update_fields=["last_confirmed_at", "next_check_at"])
    case = ContinuityCase.objects.select_for_update().filter(owner=owner, state__in=OPEN_STATES).first()
    if case:
        case.state, case.state_changed_at, case.closed_at = S.CANCELADO, now, now
        case.approved_at = None  # la aprobación deja de permitir la entrega
        case.save(update_fields=["state", "state_changed_at", "closed_at", "approved_at"])
        record("continuidad.cancelado", actor=owner, target=case)
    record("continuidad.confirmada", actor=owner)
    return plan, case


def set_interval(owner, interval_days: int) -> CheckinPlan:
    plan = plan_for(owner)
    plan.interval_days = interval_days
    plan.next_check_at = plan.last_confirmed_at + days(interval_days)
    plan.save(update_fields=["interval_days", "next_check_at"])
    return plan


# ---------------------------------------------------------------- planificador (idempotente)

def _notify_owner(case: ContinuityCase, kind: str, seq: int, now) -> bool:
    """Crea el aviso una sola vez. Devuelve False si ya existía (otra ejecución lo hizo)."""
    try:
        with transaction.atomic():
            Notice.objects.create(case=case, kind=kind, seq=seq, created_at=now)
    except IntegrityError:
        return False
    owner = case.owner
    text = (
        "Es la hora de tu comprobación periódica" if kind == "recordatorio"
        else f"Aviso {seq}: no hemos recibido tu confirmación de actividad"
    )
    send_mail(
        subject=f"{text} (demo)",
        message=(
            f"Hola, {owner.display_name}:\n\n{text}. Entra en la app y pulsa «Estoy bien» en «Actividad».\n\n"
            "Mientras no confirmes, no se entrega nada: la falta de respuesta solo genera avisos y, al final, "
            "una revisión por una persona autorizada.\n\n— Legado Digital (demo). Mensaje simulado en el buzón de desarrollo."
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[owner.email],
    )
    record(f"continuidad.{kind}", actor=None, target=case, owner=owner)
    return True


def tick() -> dict:
    """Una pasada del planificador. Repetirla no duplica avisos, casos ni entregas."""
    now = clock.now()
    done = {"abiertos": 0, "avisos": 0, "a_revision": 0, "entregados": 0}

    # 1. Plazo vencido sin caso abierto → caso nuevo y recordatorio.
    for plan in CheckinPlan.objects.filter(next_check_at__lte=now).select_related("owner"):
        if ContinuityCase.objects.filter(owner=plan.owner, state__in=OPEN_STATES).exists():
            continue
        if ContinuityCase.objects.filter(owner=plan.owner, opened_at__gte=plan.next_check_at).exists():
            continue  # este vencimiento ya generó un caso (por ejemplo, rechazado)
        try:
            with transaction.atomic():
                case = ContinuityCase.objects.create(owner=plan.owner, opened_at=now, state_changed_at=now)
        except IntegrityError:
            continue  # otra ejecución lo acaba de abrir
        done["abiertos"] += 1
        record("continuidad.caso_abierto", actor=None, target=case, owner=plan.owner)
        _notify_owner(case, "recordatorio", 1, now)

    # 2 y 3. Avisos y paso a revisión. Cada caso se bloquea para que dos ejecuciones no lo pisen.
    for pk in ContinuityCase.objects.filter(state__in=[S.CONFIRMACION_PENDIENTE, S.AVISOS]).values_list("pk", flat=True):
        with transaction.atomic():
            case = ContinuityCase.objects.select_for_update(skip_locked=True).filter(pk=pk).select_related("owner").first()
            if case is None or case.state not in (S.CONFIRMACION_PENDIENTE, S.AVISOS):
                continue
            sent = case.notices.filter(kind="aviso").count()
            if case.state == S.CONFIRMACION_PENDIENTE and case.state_changed_at + days(cfg("GRACE_DAYS")) <= now:
                case.state, case.state_changed_at = S.AVISOS, now
                case.save(update_fields=["state", "state_changed_at"])
                done["avisos"] += _notify_owner(case, "aviso", 1, now)
            elif case.state == S.AVISOS:
                last = case.notices.filter(kind="aviso").order_by("-seq").first()
                due = last is not None and last.created_at + days(cfg("WARNING_INTERVAL_DAYS")) <= now
                if due and sent < cfg("WARNINGS"):
                    done["avisos"] += _notify_owner(case, "aviso", sent + 1, now)
                elif due and sent >= cfg("WARNINGS"):
                    # Lo máximo a lo que llega la inactividad: pedir una revisión. Nunca aprueba ni entrega.
                    case.state, case.state_changed_at = S.REVISION_PENDIENTE, now
                    case.save(update_fields=["state", "state_changed_at"])
                    record("continuidad.a_revision", actor=None, target=case, owner=case.owner)
                    done["a_revision"] += 1

    # 4. Entrega de una aprobación vigente, tras la espera de la demo.
    done["notas_borradas"] = destroy_expired_secrets()

    wait = days(cfg("DELIVERY_WAIT_DAYS"))
    for pk in ContinuityCase.objects.filter(state=S.APROBACION_PRUEBA, approved_at__lte=now - wait).values_list("pk", flat=True):
        if deliver(pk):
            done["entregados"] += 1
    return done


# ---------------------------------------------------------------- revisión

class NotAllowed(Exception):
    pass


def reviewer_may_review(reviewer, case: ContinuityCase) -> bool:
    """Separación de funciones: ni el titular ni un destinatario suyo pueden revisar su caso."""
    if reviewer.role != "revisor" or reviewer.pk == case.owner_id:
        return False
    return not TrustedPerson.objects.filter(owner=case.owner, linked_user=reviewer).exists()


@transaction.atomic
def take(case_pk: int, reviewer) -> ContinuityCase:
    case = ContinuityCase.objects.select_for_update().get(pk=case_pk)
    if not reviewer_may_review(reviewer, case):
        raise NotAllowed("No puedes revisar este caso.")
    if case.state != S.REVISION_PENDIENTE:
        raise NotAllowed("Este caso no está pendiente de revisión.")
    case.state, case.state_changed_at, case.reviewer = S.REVISION_EN_CURSO, clock.now(), reviewer
    case.save(update_fields=["state", "state_changed_at", "reviewer"])
    record("revision.tomada", actor=reviewer, target=case)
    record("revision.tomada_por_revisora", actor=reviewer, target=case, owner=case.owner)
    return case


@transaction.atomic
def approve(case_pk: int, reviewer, evidence: str) -> ContinuityCase:
    case = ContinuityCase.objects.select_for_update().get(pk=case_pk)
    if not reviewer_may_review(reviewer, case) or case.reviewer_id != reviewer.pk:
        raise NotAllowed("Solo la revisora que ha tomado el caso puede aprobarlo.")
    if case.state != S.REVISION_EN_CURSO:
        raise NotAllowed("Este caso no está en revisión.")
    evidence = (evidence or "").strip()
    if len(evidence) < 10:
        raise NotAllowed("Describe la evidencia ficticia (al menos 10 caracteres).")
    now = clock.now()
    case.state, case.state_changed_at, case.approved_at = S.APROBACION_PRUEBA, now, now
    case.evidence = "[SIMULACIÓN — no es una verificación real] " + evidence[:2000]
    case.save(update_fields=["state", "state_changed_at", "approved_at", "evidence"])
    record("revision.aprobada", actor=reviewer, target=case)
    record("revision.aprobada_por_revisora", actor=reviewer, target=case, owner=case.owner)
    return case


@transaction.atomic
def reject(case_pk: int, reviewer) -> ContinuityCase:
    case = ContinuityCase.objects.select_for_update().get(pk=case_pk)
    if not reviewer_may_review(reviewer, case) or case.reviewer_id != reviewer.pk:
        raise NotAllowed("Solo la revisora que ha tomado el caso puede rechazarlo.")
    if case.state != S.REVISION_EN_CURSO:
        raise NotAllowed("Este caso no está en revisión.")
    now = clock.now()
    case.state, case.state_changed_at, case.closed_at = S.RECHAZADO, now, now
    case.save(update_fields=["state", "state_changed_at", "closed_at"])
    record("revision.rechazada", actor=reviewer, target=case)
    record("revision.rechazada_por_revisora", actor=reviewer, target=case, owner=case.owner)
    return case


# ---------------------------------------------------------------- entrega

def new_code() -> str:
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(12))
    return "-".join(raw[i : i + 4] for i in range(0, 12, 4))


def hash_code(code: str) -> str:
    clean = "".join(ch for ch in (code or "").upper() if ch.isalnum())
    return hashlib.sha256(("legado-entrega:" + clean).encode()).hexdigest()


def grant_message_aad(grant: Grant) -> bytes:
    return crypto.associated_data("grant-message", grant.pk, grant.recipient_id, 1)


def grant_secret_aad(grant: Grant) -> bytes:
    return crypto.associated_data("grant-secret", grant.pk, grant.recipient_id, 1)


class SecretGone(Exception):
    pass


@transaction.atomic
def reveal_secret(grant_pk: int, user) -> tuple[str, str]:
    """Devuelve (título, texto) una sola vez y borra la nota del servidor. Caducada o vista → SecretGone."""
    grant = active_grants_for(user).filter(pk=grant_pk, unlocked_at__isnull=False).first()
    secret = GrantSecret.objects.select_for_update().filter(grant=grant).first() if grant else None
    if secret is None:
        raise NotAllowed("No existe.")
    now = clock.now()
    if secret.viewed_at:
        raise SecretGone("Esta nota ya se abrió una vez y se borró del servidor. No se puede volver a abrir.")
    if secret.destroyed_at or (secret.expires_at and secret.expires_at <= now):
        _destroy(secret, now)
        raise SecretGone("Esta nota caducó sin abrirse y se borró del servidor.")
    text = crypto.decrypt(bytes(secret.blob), grant_secret_aad(grant)).decode("utf-8")
    secret.blob, secret.viewed_at = b"", now
    secret.save(update_fields=["blob", "viewed_at"])
    record("entrega.nota_vista", actor=user, target=grant)
    record("entrega.nota_vista_por_destinatario", actor=user, target=grant, owner=grant.owner)
    return secret.label, text


def _destroy(secret: GrantSecret, now) -> None:
    if not secret.destroyed_at:
        secret.blob, secret.destroyed_at = b"", now
        secret.save(update_fields=["blob", "destroyed_at"])


def destroy_expired_secrets() -> int:
    now = clock.now()
    n = 0
    for secret in GrantSecret.objects.filter(viewed_at__isnull=True, destroyed_at__isnull=True, expires_at__lte=now):
        _destroy(secret, now)
        n += 1
    return n


def deliver(case_pk: int) -> bool:
    """Crea las concesiones con la selección fijada y un código de entrega por destinatario. Idempotente."""
    codes = []
    with transaction.atomic():
        case = ContinuityCase.objects.select_for_update(skip_locked=True).filter(pk=case_pk).select_related("owner").first()
        if case is None or case.state != S.APROBACION_PRUEBA or case.approved_at is None or case.reviewer_id is None:
            return False
        now = clock.now()
        packages = Package.objects.filter(owner=case.owner).select_related("recipient", "recipient__linked_user")
        for package in packages:
            person = package.recipient
            # Solo personas que aceptaron la invitación y pueden recibir: escribir un correo no basta.
            if person is None or person.status != "aceptada" or not person.can_receive or person.linked_user is None:
                continue
            grant = Grant.objects.create(
                case=case, owner=case.owner, recipient=person.linked_user, person=person, title=package.title, created_at=now
            )
            message = read_message(package)
            if message:
                grant.message_blob = crypto.encrypt(message.encode(), grant_message_aad(grant))
                grant.save(update_fields=["message_blob"])
            if hasattr(package, "secret"):
                note = read_secret(package)
                GrantSecret.objects.create(
                    grant=grant, label=package.secret.label, blob=crypto.encrypt(note.encode(), grant_secret_aad(grant))
                )
            for item in package.items.select_related("document", "inventory_item"):
                if item.document_id:
                    d = item.document
                    GrantItem.objects.create(grant=grant, document=d, document_version=d.version, name=d.title, category_label=d.get_kind_display())
                else:
                    i = item.inventory_item
                    GrantItem.objects.create(
                        grant=grant, name=i.name, category_label=i.get_category_display(),
                        action_label=i.get_action_display(), instructions=i.instructions,
                    )
            code = new_code()
            DeliveryCode.objects.create(grant=grant, code_hash=hash_code(code), expires_at=now + days(cfg("DELIVERY_CODE_DAYS")))
            codes.append((grant, code))
            record("entrega.concedida", actor=None, target=grant, owner=case.owner)
            record("entrega.recibida", actor=None, target=grant, owner=person.linked_user)
        case.state, case.state_changed_at, case.closed_at = S.ENTREGADO, now, now
        case.save(update_fields=["state", "state_changed_at", "closed_at"])
        record("continuidad.entregado", actor=None, target=case, owner=case.owner)
    for grant, code in codes:
        send_mail(
            subject=f"Tienes un paquete de {case.owner.display_name} (demo)",
            message=(
                f"Hola, {grant.recipient.display_name}:\n\n"
                f"{case.owner.display_name} preparó un paquete para ti («{grant.title}»). Tras una revisión aprobada "
                "(en esta demo, una simulación), ya puedes abrirlo.\n\n"
                f"Código de entrega:\n\n    {code}\n\n"
                "Entra en la app con tu cuenta, ve a «Paquetes recibidos» y escribe el código. Solo sirve una vez "
                f"y caduca en {cfg('DELIVERY_CODE_DAYS')} días.\n\n"
                "— Legado Digital (demo con datos ficticios). Mensaje simulado en el buzón de desarrollo."
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[grant.recipient.email],
        )
    return True


def active_grants_for(user):
    return Grant.objects.filter(recipient=user, revoked_at__isnull=True, person__status="aceptada", person__linked_user=user)


@transaction.atomic
def unlock(grant_pk: int, user, code: str) -> Grant:
    grant = active_grants_for(user).select_for_update().filter(pk=grant_pk).first()
    if grant is None:
        raise NotAllowed("No existe.")
    if grant.unlocked_at:
        return grant
    dc = DeliveryCode.objects.select_for_update().filter(grant=grant).first()
    now = clock.now()
    if dc is None or dc.used_at or dc.expires_at <= now or dc.code_hash != hash_code(code):
        raise NotAllowed("El código no es válido, ya se ha usado o ha caducado.")
    dc.used_at = now
    dc.save(update_fields=["used_at"])
    grant.unlocked_at = now
    grant.save(update_fields=["unlocked_at"])
    # La nota de un solo uso empieza a caducar al abrir el paquete.
    GrantSecret.objects.filter(grant=grant, expires_at__isnull=True).update(expires_at=now + timedelta(hours=cfg("SECRET_HOURS")))
    record("entrega.abierta", actor=user, target=grant)
    record("entrega.abierta_por_destinatario", actor=user, target=grant, owner=grant.owner)
    return grant
