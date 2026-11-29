"""Configuración del backend de Legado Digital.

Todo lo que cambia entre entornos se lee de variables de entorno (ver `.env.example`).
`DJANGO_ENV` vale `development` (por defecto), `test` o `production`.
"""

import os
from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


def env_bool(name: str, default: bool = False) -> bool:
    value = env(name)
    if value is None:
        return default
    if value.lower() in ("1", "true", "yes", "on", "si", "sí"):
        return True
    if value.lower() in ("0", "false", "no", "off"):
        return False
    raise ImproperlyConfigured(f"{name} debe ser true o false, no «{value}».")


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in (env(name, default) or "").split(",") if item.strip()]


DJANGO_ENV = env("DJANGO_ENV", "development")
if DJANGO_ENV not in ("development", "test", "production"):
    raise ImproperlyConfigured("DJANGO_ENV debe ser development, test o production.")
IS_PRODUCTION = DJANGO_ENV == "production"

DEBUG = env_bool("DJANGO_DEBUG", default=DJANGO_ENV == "development")

# La clave de desarrollo solo sirve fuera de producción; en producción es obligatoria.
_DEV_SECRET_KEY = "solo-desarrollo-no-usar-en-produccion-legado-digital"
SECRET_KEY = env("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    if IS_PRODUCTION:
        raise ImproperlyConfigured("Falta DJANGO_SECRET_KEY en producción.")
    SECRET_KEY = _DEV_SECRET_KEY

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "" if IS_PRODUCTION else "localhost,127.0.0.1,[::1]")

# Reloj de demostración (SECURITY.md, sección 3): nunca activo en publicación.
# `manage.py check --deploy` falla si está activo (core/checks.py).
DEMO_MODE = env_bool("DEMO_MODE", default=False)

# Modo de la instalación: «demo» (cuentas ficticias, buzón de desarrollo, rótulos de demostración) o «real»
# (base de datos propia y vacía, registro de verdad, sin correo: código de recuperación e invitaciones por código).
# Lo que sigue siendo simulado en ambos (pagos y comprobación de un fallecimiento) se rotula siempre.
LEGADO_MODE = env("LEGADO_MODE", "demo")
if LEGADO_MODE not in ("demo", "real"):
    raise ImproperlyConfigured("LEGADO_MODE debe ser demo o real.")
if LEGADO_MODE == "real" and DEMO_MODE:
    raise ImproperlyConfigured("En modo real no se puede activar el reloj de demostración (DEMO_MODE).")

# Contraseña común de las cuentas ficticias (solo `manage.py seed_demo`, que no funciona en producción).
DEMO_PASSWORD = env("DEMO_PASSWORD")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "rest_framework",
    "core",
    "accounts",
    "inventory",
    "people",
    "documents",
    "packages",
    "continuity",
    "contracts",
    "exports",
    "planning",
    "alerts",
    "guidance",
]

# D02: cada cuántos días conviene revisar las instrucciones de un elemento (regla «revisión antigua»).
READINESS_REVIEW_DAYS = int(env("READINESS_REVIEW_DAYS", "180"))
# Recuperación asistida de la verificación en dos pasos: días de espera obligatoria antes de poder aprobarla.
MFA_RECOVERY_WAIT_DAYS = int(env("MFA_RECOVERY_WAIT_DAYS", "7"))
if MFA_RECOVERY_WAIT_DAYS < 1:
    raise ImproperlyConfigured("MFA_RECOVERY_WAIT_DAYS debe ser al menos 1: la espera es una de las protecciones de la recuperación.")

# Comprobaciones, avisos y entrega (SPEC §7). En días; la demo los recorre con el reloj de demostración (T-04).
CONTINUITY = {
    "INTERVAL_DAYS": int(env("CONTINUITY_INTERVAL_DAYS", "30")),  # cada cuánto se pide «Estoy bien»
    "GRACE_DAYS": int(env("CONTINUITY_GRACE_DAYS", "7")),  # margen antes del primer aviso
    "WARNINGS": int(env("CONTINUITY_WARNINGS", "2")),  # avisos antes de pedir revisión
    "WARNING_INTERVAL_DAYS": int(env("CONTINUITY_WARNING_INTERVAL_DAYS", "7")),
    "DELIVERY_WAIT_DAYS": int(env("CONTINUITY_DELIVERY_WAIT_DAYS", "2")),  # espera tras la aprobación de prueba
    "DELIVERY_CODE_DAYS": int(env("CONTINUITY_DELIVERY_CODE_DAYS", "30")),  # caducidad del código de entrega
    "SECRET_HOURS": int(env("CONTINUITY_SECRET_HOURS", "24")),  # nota de un solo uso: plazo desde que se abre el paquete
}

AUTH_USER_MODEL = "accounts.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "accounts.middleware.SessionCookieMiddleware",
    "core.errors.ErrorFormatMiddleware",  # formato de error único (SPEC §13.1)  # CSRF por Origin y renovación de la cookie de sesión
]

# Orígenes web que pueden cambiar datos con la cookie de sesión. Vacío: la API solo la usa la app de escritorio.
API_ALLOWED_ORIGINS: list[str] = []

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": []},
    },
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env("POSTGRES_DB", "legado"),
        "USER": env("POSTGRES_USER", "legado"),
        "PASSWORD": env("POSTGRES_PASSWORD", "" if IS_PRODUCTION else "legado"),
        "HOST": env("POSTGRES_HOST", "localhost"),
        "PORT": env("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 60,
        "OPTIONS": {"connect_timeout": 3},
    }
}

# Contraseñas con Argon2 (SECURITY.md, sección 6); PBKDF2 queda para verificar hashes antiguos.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "es"
TIME_ZONE = "Europe/Madrid"
USE_I18N = True
USE_TZ = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# API: solo JSON y denegación por defecto (SECURITY.md, sección 3, IDOR).
# Autenticación con sesiones en servidor y cookie HttpOnly (SPEC §13.2, manual «Login y sesiones»).
REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.auth.SessionCookieAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "core.errors.json_exception_handler",
    # Límites de intentos por IP (y por correo en el acceso). Ver accounts/throttles.py.
    "DEFAULT_THROTTLE_RATES": {
        "login": env("THROTTLE_LOGIN", "20/min"),
        "login_email": env("THROTTLE_LOGIN_EMAIL", "5/min"),
        "mfa": env("THROTTLE_MFA", "20/min"),
        "mfa_user": env("THROTTLE_MFA_USER", "5/min"),
        "mfa_manage": env("THROTTLE_MFA_MANAGE", "20/hour"),
        "register": env("THROTTLE_REGISTER", "10/hour"),
        "password_reset": env("THROTTLE_PASSWORD_RESET", "10/hour"),
        "password_change": env("THROTTLE_PASSWORD_CHANGE", "10/hour"),
        "email_verification": env("THROTTLE_EMAIL_VERIFICATION", "20/hour"),
        "recovery": env("THROTTLE_RECOVERY", "10/hour"),
        "unlock": env("THROTTLE_UNLOCK", "20/hour"),
        "alerts_sync": env("THROTTLE_ALERTS_SYNC", "6/hour"),
        "invitation": env("THROTTLE_INVITATION", "20/hour"),
        "delivery_code": env("THROTTLE_DELIVERY_CODE", "20/hour"),
        "export": env("THROTTLE_EXPORT", "20/hour"),
    },
}

# Sesiones: ver accounts/sessions.py (7 días deslizantes, 30 como máximo, 10 por cuenta).

# Recuperación de contraseña: el código caduca en 1 hora.
PASSWORD_RESET_TIMEOUT = 60 * 60

# Correo: la demo nunca envía mensajes reales. Por defecto se escriben en el «buzón de desarrollo»
# (una carpeta del servidor, fuera del repositorio). Las pruebas usan el buzón en memoria de Django.
EMAIL_BACKEND = env("EMAIL_BACKEND", "django.core.mail.backends.filebased.EmailBackend")
EMAIL_FILE_PATH = env("EMAIL_FILE_PATH", str(BASE_DIR / "var" / "correo-desarrollo"))
DEFAULT_FROM_EMAIL = "Legado Digital (demo) <no-responder@legado.invalid>"

# Documentos cifrados (SECURITY §4). Tres lugares separados: PostgreSQL (metadatos), la carpeta de archivos cifrados
# y el llavero con las claves maestras. Ninguno contiene lo de los otros. Ambas carpetas quedan fuera del repositorio
# (var/ está en .gitignore); en publicación conviene ponerlas fuera de la carpeta del proyecto y en volúmenes distintos.
LEGADO_DOCUMENTS_DIR = env("LEGADO_DOCUMENTS_DIR", str(BASE_DIR / "var" / "documentos"))
LEGADO_KEYRING_DIR = env("LEGADO_KEYRING_DIR", str(BASE_DIR / "var" / "llavero"))
DOCUMENT_MAX_BYTES = int(env("DOCUMENT_MAX_MB", "20")) * 1024 * 1024
if Path(LEGADO_KEYRING_DIR).resolve() == Path(LEGADO_DOCUMENTS_DIR).resolve() or Path(LEGADO_KEYRING_DIR).resolve().is_relative_to(
    Path(LEGADO_DOCUMENTS_DIR).resolve()
):
    raise ImproperlyConfigured("El llavero no puede estar dentro de la carpeta de documentos cifrados.")

# Caché para los límites de intentos (memoria del proceso; suficiente para un solo servidor de demo).
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "legado"}}

# Cabeceras de seguridad.
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "no-referrer"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

if IS_PRODUCTION:
    SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", default=True)
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if env_bool("DJANGO_BEHIND_PROXY") else None
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 365
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True

# Registros sin contenido de usuario: solo nivel, origen y mensaje.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": env("DJANGO_LOG_LEVEL", "INFO")},
}
