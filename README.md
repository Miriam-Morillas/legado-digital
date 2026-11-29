# Legado Digital (nombre provisional)

Aplicación de escritorio para organizar la vida digital de una persona y preparar instrucciones y contenidos para sus personas de confianza. Es una **demo con datos ficticios**. El nombre es provisional y no se ha comprobado su disponibilidad de marca ni de dominio.

## Qué hace

Cuando una persona falta, su familia se encuentra con cuentas, suscripciones, fotos y documentos sin saber qué existe ni qué hacer con cada cosa. Legado Digital ayuda a dejarlo ordenado en vida:

1. **Mi legado:** un inventario de cuentas y bienes digitales (correo, redes, banca, fotos, suscripciones…) con **una acción prevista** para cada uno: conservar, entregar, solicitar el cierre o eliminar, y quién se encarga.
2. **Personas de confianza:** se invitan con un código. Aceptar **no da acceso** a nada; solo indica que se confía en esa persona.
3. **Documentos:** PDF, TXT, JPG o PNG de hasta 20 MB, guardados **cifrados en el servidor** (AES-256-GCM, con las claves aparte).
4. **Paquetes:** para cada persona, un mensaje y una selección explícita de elementos y documentos. Se puede ver antes «lo que recibiría».
5. **Actividad («Estoy bien»):** cada 30 días la app pide confirmar que todo va bien. Si no hay respuesta, envía un recordatorio y dos avisos y abre una **revisión humana**. **La inactividad nunca entrega nada por sí sola:** una revisora tiene que aprobarlo con evidencia, y la entrega (de prueba) llega dos días después con un código de un solo uso.

Además: guía «Tu plan, paso a paso», búsqueda general, orientación tras un fallecimiento con enlaces oficiales (sin IA), avisos de seguridad de INCIBE, revisión de contraseñas expuestas (opcional y por rango), exportación ZIP, guía portable y copias de seguridad verificables.

## Qué hay hoy (entrega del 29-11-2026, Windows)

Estado detallado en `STATUS.md`; evidencias en `CHECKLIST.md`.

| Pieza | Qué hace |
| --- | --- |
| App de escritorio (`desktop/`) | Electron 45 + React 19 + TypeScript estricto. Los cuatro apartados («Mi legado», «Personas de confianza», «Documentos», «Actividad»), «Paquetes recibidos», «Invitaciones recibidas», «Servicio y exportación», «Necesito orientación», «Avisos de seguridad», «Mi cuenta» y «Ayuda», con pantallas propias para la revisora y la aseguradora. La interfaz no toca la red: todo pasa por el proceso principal. Se bloquea tras 10 minutos sin uso. |
| API (`backend/`) | Django 5.2 + DRF + PostgreSQL, en capas como en el manual «Tu primer endpoint REST»: rutas (`urls.py`), controladores (`views.py`), repositorios (`repositories.py`, con el filtro por propietario dentro de la consulta), servicios y un formato de error único `{error, code, fields}`. Endpoints en `SPEC.md` §13.3. |
| Cuentas y sesiones | Según el manual «Login y sesiones»: sesiones en servidor con cookie HttpOnly (sin JWT), solo el SHA-256 del token en la base de datos, 7 días deslizantes y 30 de máximo, rotación al entrar, cierre primero en el servidor y mismo mensaje exista o no la cuenta. Contraseñas con Argon2. Verificación en dos pasos (TOTP) opcional, verificación del correo y código de recuperación. |
| Datos (PostgreSQL) | Tablas por app con campos de auditoría (`created_at`, `updated_at`, `created_by`, `updated_by`) e historial sin contenido en `core_auditevent`. |
| Web (`web/`) | Presentación y descarga del instalador de Windows con su SHA-256. |
| Instalador | Windows: `.exe` NSIS sin firmar, generado e instalado en Windows 11. Linux: aparcado por ahora. |

Dos versiones: la **demo** (datos y cuentas ficticias, reloj que se puede adelantar, correos simulados en un buzón local) y la **versión real** (base de datos propia y vacía, registro de verdad y sin correo).

## Documentos

- `SPEC.md`: qué se construye y por qué. La §13 recoge la especificación de clase: API REST, errores, sesiones, endpoints y reglas de negocio.
- `docs/casos-de-uso.md`: 37 casos de uso con actor, objetivo y excepciones.
- `docs/esquema-pantallas.svg`: esquema de pantallas (organización; no forma parte de la app).
- `CHECKLIST.md`: mínimos M01-M22, D01-D03, fase final E01-E15 y pruebas, con su estado real y cómo se comprobó.
- `STATUS.md`: qué hay hecho, qué bloquea y cómo enseñar la demo.
- `SECURITY.md`: modelo de amenazas, sesiones, cifrado, claves y límites conocidos.
- `ROADMAP.md`: versiones 2.0 y 3.0 (solo planificación).
- `CLAUDE.md`: contexto, reglas de trabajo, comandos y harness (hooks, revisor y auditor de seguridad).

## Empezar rápido (Windows)

Con el backend ya instalado (ver «Puesta en marcha»), basta con abrir la app: arranca sola el servidor de la versión real, sin ventanas, y lo para al cerrarse. A mano: doble clic en **«Iniciar Legado Digital.cmd»** para la versión real (base de datos propia y vacía, registro de verdad, sin correo) o en **«Iniciar demo.cmd»** para la demo con cuentas ficticias. Después abre la app. Para copias: **«Hacer copia de seguridad.cmd»** y **«Restaurar copia de seguridad.cmd»** (solo restaura en una instalación vacía y lo comprueba todo antes).

## Requisitos

- **Python** 3.12 o posterior (probado con 3.13). En Windows el comando es `python`.
- **Node.js** 22 o posterior (probado con 24) y **pnpm 12** para la app: `npm install -g pnpm@12.21.0`.
- **PostgreSQL** 16 o posterior (probado con 19 en el puerto 5433), con el rol y la base de datos `legado` (`backend/README.md`).

## Puesta en marcha

Probado en **Windows 11** (PowerShell).

1. Backend, una sola vez (en `backend/`):

   ```text
   python -m venv .venv
   .venv\Scripts\python -m pip install --require-hashes --only-binary :all: -r requirements.lock
   .venv\Scripts\python manage.py migrate
   .venv\Scripts\python manage.py create_keys
   .venv\Scripts\python manage.py seed_demo
   ```

   `create_keys` crea el llavero de cifrado en `var/llavero/`. **Haz una copia de seguridad aparte: sin él, los documentos no se recuperan.** `seed_demo` crea las cuentas ficticias (Ana, Bruno, Luis, Marta, la revisora y la aseguradora), con la contraseña común en `var/cuentas-demo.txt`.

2. Servidor (si el puerto de PostgreSQL no es 5432, define antes `POSTGRES_PORT`; `DEMO_MODE=true` activa el reloj de la demo):

   ```text
   .venv\Scripts\python manage.py runserver 127.0.0.1:8000
   ```

3. App (en `desktop/`):

   ```text
   pnpm install
   pnpm start
   ```

   O instala el `.exe` de `desktop/release/` (sin firmar: SmartScreen → «Más información» → «Ejecutar de todas formas»).

### Alternativa: todo el servidor con Docker Compose

Si tienes Docker, `compose.yaml` arranca PostgreSQL, el backend, el planificador y el buzón de desarrollo sin instalar Python ni PostgreSQL (SPEC T-07). Solo para desarrollo y demo.

```text
docker compose up -d --build --wait
docker compose exec backend python manage.py seed_demo
```

- La API queda en `http://127.0.0.1:8000` (otro puerto: `LEGADO_PORT=8001`). La app se conecta igual (`LEGADO_BACKEND_URL`).
- Los datos viven en volúmenes separados: `basedatos`, `documentos` (cifrados), `llavero` (claves, aparte de lo demás) y `correo` (buzón de desarrollo). `docker compose down` los conserva; `docker compose down -v` **los borra**, llavero incluido.
- La contraseña de las cuentas ficticias: `docker compose exec backend cat var/cuentas-demo.txt`. Los mensajes simulados: `docker compose exec backend ls /datos/correo`.
- `DEMO_MODE=true` activa el reloj de la demo; `SCHEDULER_SECONDS` cambia cada cuánto pasa el planificador (60 s).
- Copia del llavero: `docker compose cp backend:/datos/llavero ./copia-llavero` (guárdala fuera del proyecto).

## Comprobaciones

```text
cd backend  &&  .venv\Scripts\python -m pytest          # 308 pruebas (17 de seguridad de sesiones, escritas antes del código)
cd desktop  &&  pnpm run typecheck && pnpm test          # 127 pruebas
cd desktop  &&  pnpm run test:e2e                        # 33 en la ventana real (fuera de la vista)
cd desktop  &&  pnpm run test:e2e:accesibilidad          # axe-core en 59 pantallas
cd desktop  &&  pnpm run test:e2e:pantallas              # 1366×768, 1920×1080, ventana estrecha y zoom 125-200 %
cd desktop  &&  pnpm run test:e2e:teclado                # 7 solo con teclado
cd desktop  &&  pnpm run test:e2e:entrega                # 12: ensayo, preparación, guía, avisos, revisión, entrega, nota, aseguradora
npm run web:test                                         # 20 pruebas de la web
```

## Cómo enseñar el proceso de entrega

Ver «Cómo enseñar la demo de entrega» en `STATUS.md`. Se adelanta el reloj con `manage.py demo_clock`, se ejecuta el planificador con `manage.py run_scheduler`, la revisora aprueba en la app y Luis abre su paquete con el código del buzón de desarrollo (`backend/var/correo-desarrollo/`).

## Estructura

```text
config/brand.json   nombre, textos de marca y paleta (fuente única)
design/             logo (diario con cierre), iconos, contraste y generadores
web/                web de presentación y descarga
backend/            Django: accounts, inventory, people, documents, packages, continuity, contracts, exports
desktop/            Electron + React/TypeScript
docs/               casos de uso, esquema de pantallas, notas de versión y prompt original
```

## Alcance honesto

- **Solo en local.** La app y su servidor funcionan en el mismo ordenador (el servidor escucha solo en `127.0.0.1`); los datos, los documentos cifrados y el llavero no salen de él. Todas las cuentas usan ese equipo. Con el equipo apagado, las comprobaciones y avisos no avanzan. Recomendado: cifrado del disco y una copia del llavero y de los datos fuera del equipo. Un servidor accesible desde fuera sería otra fase (ver `SPEC.md` §11 quinquies y `SECURITY.md` §5 bis).

- **Datos ficticios.** Pagos, correos y la verificación y entrega por fallecimiento son simulaciones rotuladas; no se cobra ni se envía nada real.
- **Sin entregas por inactividad.** La falta de respuesta nunca entrega información por sí sola: hace falta la aprobación de una revisora.
- **Aseguradora sin acceso.** La aseguradora nunca ve contenido privado.
- **No es un documento legal.** No sustituye un testamento ni es asesoramiento jurídico.
- **Cifrado en el servidor.** Es cifrado en el servidor, **no de extremo a extremo**: el servicio que tiene las claves puede descifrar para quien tiene permiso.
