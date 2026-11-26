"""API de personas de confianza (titular) e invitaciones recibidas (persona invitada).

Reglas (SPEC §5, CHECKLIST M09):
- Todo lo del titular se limita a sus propias personas: un id ajeno responde 404.
- Una invitación aceptada vincula una cuenta, pero no da acceso a inventario, documentos ni paquetes.
- Para aceptar hace falta el código **y** una cuenta de titular con el mismo correo que la invitación.
"""

from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsTitular
from accounts.throttles import IPScopedThrottle
from core.models import record

from .models import Invitation, TrustedPerson, hash_code, new_code
from .serializers import CodeSerializer, TrustedPersonSerializer

INVITATION_DAYS = 14
INVALID_CODE = {
    "error": "invalid_code",
    "detail": "El código no es válido para esta cuenta, ya se ha usado o ha caducado. "
    "Comprueba que has entrado con el mismo correo al que se envió la invitación.",
}


class OwnedPeopleMixin:
    serializer_class = TrustedPersonSerializer
    permission_classes = [IsAuthenticated, IsTitular]

    def get_queryset(self):
        return TrustedPerson.objects.filter(owner=self.request.user)


class PeopleListView(OwnedPeopleMixin, generics.ListCreateAPIView):
    def perform_create(self, serializer):
        with transaction.atomic():
            person = serializer.save(owner=self.request.user)
            record("persona.creada", actor=self.request.user, target=person)


class PersonDetailView(OwnedPeopleMixin, generics.RetrieveUpdateDestroyAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def perform_update(self, serializer):
        with transaction.atomic():
            person = serializer.save()
            record("persona.modificada", actor=self.request.user, target=person)

    def perform_destroy(self, instance):
        with transaction.atomic():
            record("persona.eliminada", actor=self.request.user, target=instance)
            instance.delete()


class PersonActionView(OwnedPeopleMixin, generics.GenericAPIView):
    http_method_names = ["post", "options"]

    def respond(self, person):
        return Response(TrustedPersonSerializer(person, context={"request": self.request}).data)


class InviteView(PersonActionView):
    """Envía (o reenvía) la invitación. El código anterior deja de valer."""

    def post(self, request, pk):
        with transaction.atomic():
            person = generics.get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            if person.status == TrustedPerson.Status.ACEPTADA:
                return Response(
                    {"error": "already_accepted", "detail": "Esta persona ya ha aceptado. No hace falta invitarla otra vez."},
                    status=status.HTTP_409_CONFLICT,
                )
            person.invitations.filter(used_at__isnull=True).delete()
            code = new_code()
            invitation = Invitation.objects.create(
                person=person, code_hash=hash_code(code), expires_at=timezone.now() + timedelta(days=INVITATION_DAYS)
            )
            person.status = TrustedPerson.Status.INVITADA
            person.linked_user = None
            person.responded_at = None
            person.save(update_fields=["status", "linked_user", "responded_at", "updated_at"])
            record("persona.invitada", actor=request.user, target=person)
        # Tras guardar: el código ya es el único válido. En la demo se escribe en el buzón de desarrollo.
        send_invitation_email(person, code, invitation)
        response = self.respond(person)
        # Sin correo, quien invita le pasa el código por su cuenta. Solo vale para una cuenta con el correo invitado.
        response.data["invitation_code"] = code
        return response


class RevokeView(PersonActionView):
    """Anula la invitación pendiente o el vínculo aceptado. No se puede deshacer: habría que invitar de nuevo."""

    def post(self, request, pk):
        with transaction.atomic():
            person = generics.get_object_or_404(self.get_queryset().select_for_update(), pk=pk)
            if person.status not in (TrustedPerson.Status.INVITADA, TrustedPerson.Status.ACEPTADA):
                return Response(
                    {"error": "nothing_to_revoke", "detail": "No hay ninguna invitación ni vínculo que revocar."},
                    status=status.HTTP_409_CONFLICT,
                )
            person.invitations.filter(used_at__isnull=True).delete()
            person.status = TrustedPerson.Status.REVOCADA
            person.linked_user = None
            person.save(update_fields=["status", "linked_user", "updated_at"])
            record("persona.revocada", actor=request.user, target=person)
        return self.respond(person)


def send_invitation_email(person: TrustedPerson, code: str, invitation: Invitation) -> None:
    owner = person.owner.display_name
    body = (
        f"Hola, {person.name}:\n\n"
        f"{owner} te ha añadido como persona de confianza en Legado Digital"
        f"{f' ({person.relationship})' if person.relationship else ''}.\n\n"
        f"Código de invitación:\n\n    {code}\n\n"
        f"Para responder, entra en la app con una cuenta con este correo ({person.email}) y ve a "
        "«Invitaciones recibidas». Si aún no tienes cuenta, puedes crearla con este mismo correo.\n"
        f"El código caduca el {timezone.localtime(invitation.expires_at):%d/%m/%Y} y solo sirve una vez.\n\n"
        "Aceptar no te da acceso a su legado. Solo indica que confía en ti. Si algún día te corresponde recibir "
        "algo, será después de una revisión aprobada.\n\n"
        "— Legado Digital (demo con datos ficticios). Este mensaje no se envía por internet: queda en el buzón "
        "de desarrollo del servidor."
    )
    send_mail(
        subject=f"{owner} te ha invitado como persona de confianza (demo)",
        message=body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[person.email],
    )


# ---------------------------------------------------------------- persona invitada

class InvitationBaseView(APIView):
    """Solo cuentas de titular (personas). Revisores y aseguradoras no pueden ser personas de confianza."""

    permission_classes = [IsAuthenticated, IsTitular]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "invitation"
    http_method_names = ["post", "options"]

    def find(self, request, *, lock=False):
        serializer = CodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        qs = Invitation.objects.select_related("person", "person__owner")
        if lock:
            qs = qs.select_for_update(of=("self", "person"))
        invitation = qs.filter(code_hash=hash_code(serializer.validated_data["code"])).first()
        if (
            invitation is None
            or not invitation.is_usable
            or invitation.person.email != request.user.email
            or invitation.person.owner_id == request.user.id
        ):
            return None
        return invitation

    @staticmethod
    def preview(invitation: Invitation) -> dict:
        person = invitation.person
        return {
            "owner_name": person.owner.display_name,
            "relationship": person.relationship,
            "can_receive": person.can_receive,
            "expires_at": invitation.expires_at.isoformat(),
        }


class InvitationLookupView(InvitationBaseView):
    def post(self, request):
        invitation = self.find(request)
        if invitation is None:
            return Response(INVALID_CODE, status=status.HTTP_404_NOT_FOUND)
        return Response(self.preview(invitation))


class InvitationRespondView(InvitationBaseView):
    accept = True

    def post(self, request):
        with transaction.atomic():
            invitation = self.find(request, lock=True)
            if invitation is None:
                return Response(INVALID_CODE, status=status.HTTP_404_NOT_FOUND)
            person = invitation.person
            now = timezone.now()
            invitation.used_at = now
            invitation.save(update_fields=["used_at"])
            person.status = TrustedPerson.Status.ACEPTADA if self.accept else TrustedPerson.Status.RECHAZADA
            person.linked_user = request.user if self.accept else None
            person.responded_at = now
            person.save(update_fields=["status", "linked_user", "responded_at", "updated_at"])
            suffix = "aceptada" if self.accept else "rechazada"
            record(f"invitacion.{suffix}", actor=request.user, target=person, owner=person.owner)
            record(f"invitacion.{suffix}_por_mi", actor=request.user, target=person)
        return Response({**self.preview(invitation), "status": person.status})


class InvitationDeclineView(InvitationRespondView):
    accept = False


class TrustedByView(APIView):
    """Quién te ha nombrado persona de confianza. Solo el nombre del titular y la relación: nada de su legado."""

    permission_classes = [IsAuthenticated, IsTitular]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        people = TrustedPerson.objects.filter(linked_user=request.user, status=TrustedPerson.Status.ACEPTADA).select_related("owner")
        body = [
            {
                "id": p.id,
                "owner_name": p.owner.display_name,
                "relationship": p.relationship,
                "can_receive": p.can_receive,
                "accepted_at": p.responded_at.isoformat() if p.responded_at else None,
            }
            for p in people
        ]
        return Response(body, headers={"Cache-Control": "no-store"})
