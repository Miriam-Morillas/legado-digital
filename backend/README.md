# Backend (Django + DRF + PostgreSQL)

Estado: fase 1, segunda tarea. Configuración por entorno, API JSON con denegación por defecto, `GET /api/v1/health/`, comprobación de publicación contra `DEMO_MODE`, **cuentas** (`accounts/`), **inventario** (`inventory/`) y **registro de actividad** (`core.AuditEvent`). Todavía no hay documentos, cifrado ni el resto del legado: ver `../CHECKLIST.md`.

## API disponible

| Ruta | Qué hace |
| --- | --- |
| `GET /api/v1/health/` | Estado del servicio y de PostgreSQL (público). |
| `POST /api/v1/auth/register/` | Crea una cuenta de titular y devuelve un token. |
| `POST /api/v1/auth/login/` | Devuelve un token (límite de intentos por IP y por correo). |
| `POST /api/v1/auth/logout/` · `logout-all/` | Revoca el token actual o todos. |
| `GET /api/v1/auth/me/` | Cuenta actual. |
| `POST /api/v1/auth/password-reset/` · `password-reset/confirm/` | Código de recuperación por el buzón de desarrollo y cambio de contraseña. |
| `GET/POST /api/v1/inventory/` | Lista (con `q`, `category`, `action`) o crea elementos del titular. |
| `GET/PATCH/DELETE /api/v1/inventory/<id>/` | Un elemento propio (uno ajeno responde 404). |
| `GET /api/v1/activity/events/` | Historial de la propia cuenta, sin contenido. |
| `GET/POST /api/v1/people/` · `GET/PATCH/DELETE /api/v1/people/<id>/` | Personas de confianza del titular (una ajena responde 404). |
| `POST /api/v1/people/<id>/invite/` · `revoke/` | Envía la invitación (código al buzón de desarrollo) o la revoca. |
| `POST /api/v1/invitations/lookup/` · `accept/` · `decline/` | La persona invitada ve el resumen y responde. Exige el código y una cuenta con el mismo correo. |
| `GET /api/v1/invitations/trusted-by/` | Quién te ha nombrado persona de confianza (sin datos de su legado). |
| `GET/POST /api/v1/documents/` | Lista o sube un documento propio (multipart: `file`, `title`, `description`). Se guarda cifrado. |
| `GET/PATCH/DELETE /api/v1/documents/<id>/` | Datos descriptivos de un documento propio; borrarlo elimina también el archivo cifrado. |
| `GET /api/v1/documents/<id>/download/` | Descifra y entrega el original como adjunto (solo su titular). |
| `GET/POST/PATCH/DELETE /api/v1/packages/…` | Paquetes por destinatario con mensaje cifrado y selección explícita. |
| `GET/PATCH /api/v1/continuity/` · `POST continuity/confirm/` | Plan de comprobaciones del titular y «Estoy bien». |
| `GET /api/v1/review/cases/` · `POST …/<id>/take/`, `approve/`, `reject/` | Solo cuentas de revisión: datos mínimos del caso y aprobación con evidencia ficticia. |
| `GET /api/v1/received/` · `POST …/<id>/unlock/` · `GET …/<id>/` · `GET …/<id>/documents/<doc>/download/` | Paquetes entregados al destinatario; se abren con el código de entrega. |

## Planificador y reloj de la demo

```bash
python manage.py run_scheduler              # una pasada; --loop 60 para repetir cada minuto
python manage.py demo_clock --advance-days 8   # solo con DEMO_MODE=true
```

El planificador abre los casos vencidos, envía los avisos simulados, pasa a revisión y entrega las aprobaciones vigentes. Repetirlo no duplica nada. La inactividad nunca aprueba ni entrega.

## Llavero y documentos cifrados

Antes de subir documentos hay que crear el llavero, una sola vez (repetirlo no cambia nada):

```bash
python manage.py create_keys
```

- Las claves quedan en `var/llavero/` (`LEGADO_KEYRING_DIR`).
- Los archivos cifrados quedan en `var/documentos/` (`LEGADO_DOCUMENTS_DIR`).
- El llavero no puede estar dentro de la carpeta de documentos.
- `create_keys --rotate` crea una clave nueva y las anteriores siguen sirviendo para leer.
- Copia de seguridad: guarda el llavero aparte de la base de datos y de los archivos. **Si se pierde, los documentos no se pueden recuperar.**
- Límite por archivo: 20 MB (`DOCUMENT_MAX_MB`).

Autenticación: cabecera `Authorization: Token <token>`. Detalles en `../SPEC.md` (T-01) y `../SECURITY.md`.

## Cuentas ficticias y buzón de desarrollo

```bash
python manage.py seed_demo
```

Crea (una sola vez; repetirlo no duplica nada) dos titulares, Ana y Bruno, dos futuros destinatarios, una revisora y una aseguradora, todos con correos `@demo.legado.test`, y algunos elementos de inventario de ejemplo. La contraseña común se toma de `DEMO_PASSWORD` o se genera y se guarda en `var/cuentas-demo.txt`. `--reset-passwords` la vuelve a aplicar. No funciona con `DJANGO_ENV=production`.

La demo nunca envía correos reales: los mensajes, como el código de recuperación, se escriben en `var/correo-desarrollo/`. La carpeta `var/` está fuera del repositorio.

## Requisitos

- Python 3.12 o posterior (probado con 3.13).
- PostgreSQL 16 en marcha, con un usuario y una base de datos `legado` (contraseña `legado`, solo en desarrollo local):

```bash
psql -U postgres -c "create role legado login password 'legado' createdb;" -c "create database legado owner legado;"
```

## Puesta en marcha

Linux:

```bash
python3 -m venv .venv && . .venv/bin/activate
```

Windows (PowerShell): `python -m venv .venv` y `.venv\Scripts\Activate.ps1` (el lanzador `py` no siempre está instalado). Si PostgreSQL escucha en otro puerto, defínelo antes con `POSTGRES_PORT` (por ejemplo, `setx POSTGRES_PORT 5433` y abrir una terminal nueva).

Instalación con versiones exactas y hashes obligatorios (pip rechaza cualquier archivo cuyo SHA-256 no coincida con el de `requirements.lock`):

```bash
python -m pip install --require-hashes --only-binary :all: -r requirements.lock
```

Probado así en Linux y en Windows 11 (22-11-2026). `colorama` y `tzdata` solo se instalan en Windows.

```bash
python manage.py migrate
```

```bash
python manage.py runserver 127.0.0.1:8000
```

Comprobación: `http://127.0.0.1:8000/api/v1/health/` responde `{"status": "ok", ..., "database": "ok"}`. Si PostgreSQL no responde, devuelve HTTP 503 con `"database": "error"` y sin detalles internos.

`requirements.txt` y `requirements-dev.txt` fijan rangos; `requirements.lock` es la lista exacta con la que se probó, con los SHA-256 publicados en PyPI. Si cambias una versión, vuelve a generar sus hashes (todas las ruedas y el sdist, para que sirva en Linux y Windows) y comprueba que la versión tenga al menos 7 días.

## Pruebas y comprobaciones

```bash
pytest
```

```bash
python manage.py check
```

```bash
DJANGO_ENV=production DJANGO_SECRET_KEY=una-clave-larga-de-prueba DJANGO_ALLOWED_HOSTS=demo.example.test python manage.py check --deploy
```

Resultado esperado de `check --deploy` en producción: solo el aviso `security.W021` (HSTS preload), aceptado porque la demo no tiene dominio propio. Con `DEMO_MODE=true` falla con `legado.E001`.

## Configuración

Variables en `.env.example`. En `production` son obligatorias `DJANGO_SECRET_KEY` y `DJANGO_ALLOWED_HOSTS`, y se activan HTTPS obligatorio, HSTS y cookies seguras.
