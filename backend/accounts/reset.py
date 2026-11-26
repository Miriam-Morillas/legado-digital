"""Recuperación de contraseña con el generador de tokens de Django y el buzón de desarrollo.

El código que recibe la persona es `<uid>.<token>`. El token de Django deja de valer al cambiar la contraseña
o al iniciar sesión, y caduca a los PASSWORD_RESET_TIMEOUT segundos. En la demo el correo no sale del equipo:
se escribe en el buzón de desarrollo (EMAIL_FILE_PATH).
"""

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from .models import User


def make_code(user: User) -> str:
    return f"{urlsafe_base64_encode(force_bytes(user.pk))}.{default_token_generator.make_token(user)}"


def user_for_code(code: str) -> User | None:
    uid, sep, token = (code or "").strip().partition(".")
    if not sep or not uid or not token:
        return None
    try:
        pk = int(force_str(urlsafe_base64_decode(uid)))
        user = User.objects.get(pk=pk, is_active=True)
    except (ValueError, TypeError, OverflowError, User.DoesNotExist):
        return None
    return user if default_token_generator.check_token(user, token) else None


def send_reset_email(user: User) -> None:
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    body = (
        f"Hola, {user.display_name}:\n\n"
        "Alguien (seguramente tú) ha pedido restablecer la contraseña de tu cuenta de Legado Digital.\n\n"
        f"Código de recuperación:\n\n    {make_code(user)}\n\n"
        "Cópialo en la app, en «He olvidado mi contraseña» → «Ya tengo un código».\n"
        f"Caduca en {minutes} minutos y solo sirve una vez. Al cambiar la contraseña se cerrarán tus sesiones abiertas.\n\n"
        "Si no lo has pedido tú, puedes ignorar este mensaje: tu contraseña no cambia.\n\n"
        "— Legado Digital (demo con datos ficticios). Este mensaje no se envía por internet: "
        "queda en el buzón de desarrollo del servidor."
    )
    send_mail(
        subject="Código para restablecer tu contraseña (demo)",
        message=body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
    )
