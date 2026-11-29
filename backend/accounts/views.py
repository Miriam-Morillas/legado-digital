"""Cuentas y sesión (SPEC §13.2): sesiones en servidor con cookie HttpOnly; en la base de datos solo el hash del token."""

from django.contrib.auth import authenticate, password_validation, user_logged_in, user_logged_out
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.models import record

from . import email_verification, mfa, recovery
from . import sessions as sesiones
from .models import User
from .reset import send_reset_email, user_for_code
from .serializers import (
    EmailVerificationConfirmSerializer,
    CurrentPasswordSerializer,
    LoginSerializer,
    MfaCodeSerializer,
    MfaDisableSerializer,
    MfaLoginSerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileSerializer,
    RecoverSerializer,
    RegisterSerializer,
    UserSerializer,
)
from .throttles import IPScopedThrottle, LoginEmailThrottle, MfaUserThrottle

NO_STORE = {"Cache-Control": "no-store"}


def issue_token(request, user: User) -> Response:
    """Crea una sesión nueva (rotación: la cookie anterior deja de valer) y la envía solo en la cookie HttpOnly.
    El cuerpo lleva únicamente el usuario público (`publicUser`), nunca el token."""
    token, session = sesiones.create_session(
        user, request.headers.get("User-Agent", ""), previous_token=sesiones.read_token(request)
    )
    user_logged_in.send(sender=user.__class__, request=request, user=user)
    response = Response({"user": UserSerializer(user).data}, status=status.HTTP_200_OK, headers=NO_STORE)
    sesiones.set_cookie(response, token, session.expires_at)
    response._legado_cookie_set = True
    return response


def closed_session_response(status_code=status.HTTP_204_NO_CONTENT) -> Response:
    """Respuesta que borra la cookie de sesión en el cliente (después de borrarla en el servidor)."""
    response = Response(status=status_code)
    sesiones.clear_cookie(response)
    response._legado_cookie_set = True
    return response


def locked_response(user):
    until = mfa.locked_until(user)
    hora = timezone.localtime(until).strftime("%H:%M")
    return Response(
        {"error": "mfa_locked", "detail": f"Demasiados códigos incorrectos seguidos. Por seguridad, espera hasta las {hora} para volver a intentarlo."},
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )


def check_second_factor(user, code):
    """Comprueba el código con la fila bloqueada. Devuelve (tipo, respuesta_de_error)."""
    if mfa.locked_until(user):
        return None, locked_response(user)
    kind = mfa.verify(user, code)
    if kind is None:
        record("sesion.mfa_fallido", actor=user)
        if mfa.locked_until(user):
            record("mfa.bloqueo", actor=user)
            return None, locked_response(user)
        return None, Response({"code": ["El código no es correcto o ya se ha usado."]}, status=status.HTTP_400_BAD_REQUEST)
    if kind == "respaldo":
        record("mfa.respaldo_usado", actor=user)
    return kind, None


class PublicAuthView(APIView):
    """Vistas sin sesión: no leen la cabecera Authorization, así un token caducado no las bloquea."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [IPScopedThrottle]
    http_method_names = ["post", "options"]


class RegisterView(PublicAuthView):
    throttle_scope = "register"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            user = serializer.save()
            code = recovery.issue(user)
            record("cuenta.creada", actor=user, target=user)
        response = issue_token(request, user)
        response.status_code = status.HTTP_201_CREATED
        # Se muestra una sola vez: sirve para recuperar la cuenta sin correo (accounts/recovery.py).
        response.data["recovery_code"] = code
        return response


class LoginView(PublicAuthView):
    throttle_scope = "login"
    throttle_classes = [IPScopedThrottle, LoginEmailThrottle]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        user = authenticate(request, username=email, password=serializer.validated_data["password"])
        if user is None:
            # Mismo mensaje exista o no la cuenta. Si existe, la persona verá el intento en «Actividad».
            target = User.objects.filter(email=email).first()
            if target is not None:
                record("sesion.intento_fallido", actor=target)
            return Response(
                {"error": "Correo o contraseña incorrectos.", "code": "invalid_credentials"},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        if mfa.is_enabled(user):
            # Contraseña correcta, pero falta el segundo factor: todavía no hay sesión ni token.
            record("sesion.mfa_solicitado", actor=user)
            return Response(
                {"mfa_required": True, "challenge": mfa.issue_challenge(user)}, status=status.HTTP_200_OK, headers=NO_STORE
            )
        record("sesion.iniciada", actor=user)
        return issue_token(request, user)


class LoginMfaView(PublicAuthView):
    """Segundo paso del acceso: el reto firmado del primer paso y un código de la app de autenticación (o de respaldo)."""

    throttle_scope = "mfa"
    throttle_classes = [IPScopedThrottle, MfaUserThrottle]

    def post(self, request):
        serializer = MfaLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        found = mfa.user_for_challenge(serializer.validated_data["challenge"])
        if found is None:
            return Response(
                {"error": "mfa_expired", "detail": "La verificación ha caducado. Vuelve a escribir tu correo y tu contraseña."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=found.pk)  # dos peticiones a la vez no aceptan el mismo código
            _, error = check_second_factor(user, serializer.validated_data["code"])
        if error is not None:
            return error
        if mfa.cancel_recovery(user):
            # Quien entra con su segundo factor no necesita la recuperación: si la pidió otra persona, se frena aquí.
            record("mfa.recuperacion_cancelada", actor=user)
        record("sesion.iniciada", actor=user)
        return issue_token(request, user)


class MfaRecoveryRequestView(PublicAuthView):
    """Pedir la recuperación asistida desde el segundo paso del acceso (el reto demuestra la contraseña)."""

    throttle_scope = "recovery"

    def post(self, request):
        found = mfa.user_for_challenge(str(request.data.get("challenge", "")))
        if found is None:
            return Response(
                {"error": "mfa_expired", "detail": "La verificación ha caducado. Vuelve a escribir tu correo y tu contraseña."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not mfa.recovery_available():
            return Response(
                {"error": "not_available", "detail": "En esta versión no hay recuperación asistida. Usa uno de tus códigos de respaldo."},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            req, created = mfa.request_recovery(found)
        except PermissionError as exc:
            return Response({"error": "recovery_cooldown", "detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        if created:
            record("mfa.recuperacion_pedida", actor=found, target=req)
        return Response({"available_at": req.available_at.isoformat(), "created": created}, headers=NO_STORE)


class LogoutView(APIView):
    """Revoca en el servidor el token con el que se llama."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "options"]

    def post(self, request):
        request.auth.delete()  # primero el servidor…
        user_logged_out.send(sender=request.user.__class__, request=request, user=request.user)
        record("sesion.cerrada", actor=request.user)
        return closed_session_response()  # …después la cookie


class LogoutAllView(APIView):
    """Cierra todas las sesiones de la cuenta (también esta)."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "options"]

    def post(self, request):
        sesiones.invalidate_all(request.user)
        user_logged_out.send(sender=request.user.__class__, request=request, user=request.user)
        record("sesion.cerradas_todas", actor=request.user)
        return closed_session_response()


class MeView(APIView):
    """La propia cuenta: consultarla (con la caducidad de esta sesión) y cambiar el nombre visible."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "head", "options"]

    def body(self, request):
        open_sessions = request.user.sessions.filter(expires_at__gt=timezone.now()).count()
        verified = request.user.email_verified_at
        return {
            "user": UserSerializer(request.user).data,
            "expiry": request.auth.expires_at.isoformat(),
            "sessions": open_sessions,
            "email_verified_at": verified.isoformat() if verified else None,
            "email_verification_available": email_verification.available(),
        }

    def get(self, request):
        return Response(self.body(request), headers=NO_STORE)

    def patch(self, request):
        serializer = ProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        user.display_name = serializer.validated_data["display_name"]
        user.save(update_fields=["display_name"])
        record("cuenta.nombre_cambiado", actor=user)
        return Response(self.body(request), headers=NO_STORE)


class PasswordChangeView(APIView):
    """Cambiar la contraseña con la sesión abierta. Exige la actual y cierra las demás sesiones (no esta)."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "password_change"
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(serializer.validated_data["current_password"]):
            record("contrasena.cambio_rechazado", actor=user)
            return Response({"current_password": ["La contraseña actual no es correcta."]}, status=status.HTTP_400_BAD_REQUEST)
        new = serializer.validated_data["new_password"]
        try:
            password_validation.validate_password(new, user=user)
        except DjangoValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            user.set_password(new)
            user.save(update_fields=["password"])
            closed = sesiones.invalidate_all(user, except_session=request.auth)
            record("contrasena.cambiada", actor=user)
            if mfa.cancel_recovery(user):  # cambiar la contraseña anula una recuperación asistida pendiente
                record("mfa.recuperacion_cancelada", actor=user)
        detail = "Contraseña cambiada."
        if closed:
            detail += f" Se han cerrado las otras sesiones abiertas ({closed})."
        return Response({"detail": detail}, headers=NO_STORE)


class PasswordResetRequestView(PublicAuthView):
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email=serializer.validated_data["email"], is_active=True).first()
        if user is not None and user.has_usable_password():
            send_reset_email(user)
            record("contrasena.recuperacion_pedida", actor=user)
        # Misma respuesta exista o no la cuenta: no se revela qué correos están registrados.
        return Response(
            {
                "detail": "Si hay una cuenta con ese correo, se ha enviado un código de recuperación. "
                "En esta demo el mensaje queda en el buzón de desarrollo del servidor."
            },
            status=status.HTTP_202_ACCEPTED,
        )


class PasswordResetConfirmView(PublicAuthView):
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = user_for_code(serializer.validated_data["code"])
        if user is None:
            return Response(
                {"error": "invalid_code", "detail": "El código no es válido o ha caducado. Pide uno nuevo."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        password = serializer.validated_data["new_password"]
        try:
            password_validation.validate_password(password, user=user)
        except DjangoValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            user.set_password(password)  # invalida el código: el token de Django depende del hash
            user.save(update_fields=["password"])
            sesiones.invalidate_all(user)  # cierra todas las sesiones abiertas
            record("contrasena.restablecida", actor=user)
            if mfa.cancel_recovery(user):
                record("mfa.recuperacion_cancelada", actor=user)
        return Response(
            {"detail": "Contraseña cambiada. Se han cerrado las sesiones abiertas; inicia sesión de nuevo."},
            status=status.HTTP_200_OK,
        )


class RecoverView(PublicAuthView):
    """Elegir una contraseña nueva con el código de recuperación (sin correo). Mismo error si el correo no existe."""

    throttle_scope = "recovery"
    throttle_classes = [IPScopedThrottle, LoginEmailThrottle]

    def post(self, request):
        serializer = RecoverSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = User.objects.filter(email=data["email"], is_active=True).first()
        if user is None or not recovery.matches(user, data["recovery_code"]):
            if user is not None:
                record("contrasena.recuperacion_fallida", actor=user)
            return Response(
                {"error": "invalid_recovery", "detail": "El correo o el código de recuperación no son correctos."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            password_validation.validate_password(data["new_password"], user=user)
        except DjangoValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            user.set_password(data["new_password"])
            user.save(update_fields=["password"])
            sesiones.invalidate_all(user)  # cierra todas las sesiones abiertas
            code = recovery.issue(user)  # el código usado deja de valer
            record("contrasena.recuperada_con_codigo", actor=user)
            if mfa.cancel_recovery(user):
                record("mfa.recuperacion_cancelada", actor=user)
        return Response(
            {
                "detail": "Contraseña cambiada y sesiones cerradas. Guarda tu código de recuperación nuevo: el anterior ya no vale.",
                "recovery_code": code,
            },
            headers=NO_STORE,
        )


class RecoveryCodeView(APIView):
    """Generar un código de recuperación nuevo desde «Mi cuenta» (exige la contraseña actual)."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "password_change"
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = CurrentPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["current_password"]):
            return Response({"current_password": ["La contraseña actual no es correcta."]}, status=status.HTTP_400_BAD_REQUEST)
        code = recovery.issue(request.user)
        record("cuenta.codigo_recuperacion_nuevo", actor=request.user)
        return Response({"recovery_code": code}, headers=NO_STORE)


class VerifyPasswordView(APIView):
    """Desbloquear la app tras un rato sin uso: comprueba la contraseña sin crear una sesión nueva ni cambiar nada."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "unlock"
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = CurrentPasswordSerializer(data={"current_password": request.data.get("password", "")})
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data["current_password"]):
            record("sesion.desbloqueo_fallido", actor=request.user)
            return Response({"password": ["La contraseña no es correcta."]}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MfaBaseView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "mfa_manage"
    http_method_names = ["post", "options"]

    def wrong_password(self, user):
        record("mfa.contrasena_incorrecta", actor=user)
        return Response({"current_password": ["La contraseña no es correcta."]}, status=status.HTTP_400_BAD_REQUEST)


class MfaStatusView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        user = request.user
        enabled = mfa.is_enabled(user)
        return Response(
            {
                "enabled": enabled,
                "enabled_at": user.mfa_enabled_at.isoformat() if enabled else None,
                "backup_codes_left": mfa.backup_codes_left(user) if enabled else 0,
                "recovery_available": mfa.recovery_available(),
                "recovery_request": (
                    {"created_at": pending.created_at.isoformat(), "available_at": pending.available_at.isoformat()}
                    if (pending := mfa.pending_recovery(user))
                    else None
                ),
            },
            headers=NO_STORE,
        )


class MfaSetupView(MfaBaseView):
    """Paso 1: con la contraseña actual, prepara un secreto nuevo y devuelve el QR. No activa nada todavía."""

    def post(self, request):
        user = request.user
        if mfa.is_enabled(user):
            return Response({"detail": "La verificación en dos pasos ya está activada."}, status=status.HTTP_409_CONFLICT)
        serializer = CurrentPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not user.check_password(serializer.validated_data["current_password"]):
            return self.wrong_password(user)
        return Response(mfa.start_setup(user), headers=NO_STORE)


class MfaConfirmView(MfaBaseView):
    """Paso 2: un código de la app demuestra que se ha guardado bien. Activa la MFA y entrega los códigos de respaldo."""

    def post(self, request):
        user = request.user
        if mfa.is_enabled(user):
            return Response({"detail": "La verificación en dos pasos ya está activada."}, status=status.HTTP_409_CONFLICT)
        serializer = MfaCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            locked = User.objects.select_for_update().get(pk=user.pk)
            codes = mfa.confirm_setup(locked, serializer.validated_data["code"])
            if codes is not None:
                # Las sesiones abiertas antes no pasaron el segundo factor: se cierran todas menos esta.
                closed = sesiones.invalidate_all(user, except_session=request.auth)
        if codes is None:
            return Response(
                {"code": ["El código no coincide. Comprueba que la hora del móvil es correcta."]}, status=status.HTTP_400_BAD_REQUEST
            )
        record("mfa.activada", actor=user)
        return Response({"backup_codes": codes, "sessions_closed": closed}, headers=NO_STORE)


class MfaDisableView(MfaBaseView):
    """Desactivar exige la contraseña y un código (de la app o de respaldo)."""

    def post(self, request):
        user = request.user
        if not mfa.is_enabled(user):
            return Response({"detail": "La verificación en dos pasos no está activada."}, status=status.HTTP_409_CONFLICT)
        serializer = MfaDisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not user.check_password(serializer.validated_data["current_password"]):
            return self.wrong_password(user)
        with transaction.atomic():
            locked = User.objects.select_for_update().get(pk=user.pk)
            _, error = check_second_factor(locked, serializer.validated_data["code"])
            if error is None:
                mfa.disable(locked)
                mfa.cancel_recovery(locked)  # ya no hay nada que recuperar
        if error is not None:
            return error
        record("mfa.desactivada", actor=user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MfaBackupCodesView(MfaBaseView):
    """Genera códigos de respaldo nuevos (los anteriores dejan de valer). Exige la contraseña y un código: con la
    contraseña sola se podría crear un segundo factor sin el móvil."""

    def post(self, request):
        user = request.user
        if not mfa.is_enabled(user):
            return Response({"detail": "La verificación en dos pasos no está activada."}, status=status.HTTP_409_CONFLICT)
        serializer = MfaDisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not user.check_password(serializer.validated_data["current_password"]):
            return self.wrong_password(user)
        with transaction.atomic():
            locked = User.objects.select_for_update().get(pk=user.pk)
            _, error = check_second_factor(locked, serializer.validated_data["code"])
            codes = mfa.new_backup_codes(locked) if error is None else None
        if error is not None:
            return error
        record("mfa.respaldo_renovado", actor=user)
        return Response({"backup_codes": codes}, headers=NO_STORE)


class MfaRecoveryCancelView(MfaBaseView):
    """El titular, con una sesión abierta, cancela una recuperación asistida que no ha pedido."""

    def post(self, request):
        if not mfa.cancel_recovery(request.user):
            return Response({"detail": "No hay ninguna recuperación asistida pendiente."}, status=status.HTTP_409_CONFLICT)
        record("mfa.recuperacion_cancelada", actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class IsReviewer(IsAuthenticated):
    message = "Solo las personas revisoras pueden ver estas solicitudes."

    def has_permission(self, request, view):
        return super().has_permission(request, view) and request.user.role == User.Role.REVISOR


class MfaRecoveryReviewListView(APIView):
    """Solicitudes pendientes, con los datos mínimos: nombre visible, fechas y si ya se puede decidir."""

    permission_classes = [IsReviewer]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        from continuity import clock

        from .models import MfaRecoveryRequest

        now = clock.now()
        items = MfaRecoveryRequest.objects.filter(state=MfaRecoveryRequest.State.PENDIENTE).exclude(user=request.user).select_related("user")
        return Response(
            [
                {
                    "id": r.pk,
                    "display_name": r.user.display_name,
                    "created_at": r.created_at.isoformat(),
                    "available_at": r.available_at.isoformat(),
                    "ready": now >= r.available_at,
                }
                for r in items
            ],
            headers=NO_STORE,
        )


class MfaRecoveryDecisionView(APIView):
    permission_classes = [IsReviewer]
    http_method_names = ["post", "options"]
    approve = True

    def post(self, request, pk: int):
        try:
            req = mfa.decide_recovery(pk, request.user, self.approve, str(request.data.get("evidence", "")))
        except ValueError as exc:
            return Response({"evidence": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)
        except LookupError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
        action = "mfa.recuperacion_aprobada" if self.approve else "mfa.recuperacion_rechazada"
        record(action, actor=request.user, target=req, owner=req.user)
        return Response({"state": req.state})


EMAIL_ERRORS = {
    "email_unavailable": (
        status.HTTP_409_CONFLICT,
        "Esta versión no envía correos, así que no puede verificar tu dirección. Tu cuenta funciona igual.",
    ),
    "already_verified": (status.HTTP_409_CONFLICT, "Tu correo ya está verificado."),
    "invalid_code": (status.HTTP_400_BAD_REQUEST, "El código no es válido o ha caducado. Pide uno nuevo."),
}


def email_error(exc: email_verification.EmailVerificationError) -> Response:
    code_status, message = EMAIL_ERRORS[exc.code]
    return Response({"error": message, "code": exc.code}, status=code_status, headers=NO_STORE)


class EmailVerificationRequestView(APIView):
    """Pedir un código para verificar el correo de la propia cuenta (con sesión). El código solo va en el correo."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "email_verification"
    http_method_names = ["post", "options"]

    def post(self, request):
        try:
            email_verification.request_code(request.user)
        except email_verification.EmailVerificationError as exc:
            return email_error(exc)
        record("correo.verificacion_pedida", actor=request.user)
        return Response(
            {"detail": "Te hemos enviado un código. En esta demo el mensaje queda en el buzón de desarrollo del servidor."},
            status=status.HTTP_202_ACCEPTED,
            headers=NO_STORE,
        )


class EmailVerificationConfirmView(APIView):
    """Confirmar el código. Cinco fallos anulan el código y hay que pedir otro."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [IPScopedThrottle]
    throttle_scope = "email_verification"
    http_method_names = ["post", "options"]

    def post(self, request):
        serializer = EmailVerificationConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            email_verification.confirm_code(request.user, serializer.validated_data["code"])
        except email_verification.EmailVerificationError as exc:
            record("correo.verificacion_fallida", actor=request.user)
            return email_error(exc)
        record("correo.verificado", actor=request.user)
        return Response(
            {"detail": "Correo verificado.", "email_verified_at": request.user.email_verified_at.isoformat()},
            headers=NO_STORE,
        )
