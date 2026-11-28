# Legado Digital (nombre provisional)

Aplicación de escritorio para organizar la vida digital de una persona y preparar instrucciones y contenidos para sus personas de confianza. Es una **demo con datos ficticios**. El nombre es provisional y no se ha comprobado su disponibilidad de marca ni de dominio.

## Qué hay hoy (25-11-2026)

Estado detallado en `STATUS.md`; evidencias en `CHECKLIST.md`.

| Pieza | Qué hace |
| --- | --- |
| Backend (`backend/`) | Django 5.2 + DRF + PostgreSQL. **Cuentas:** tokens revocables y recuperación por el buzón de desarrollo. **Legado:** inventario, personas de confianza con invitación, documentos cifrados (AES-256-GCM en el servidor), paquetes con mensaje cifrado y nota de un solo uso. **Proceso:** comprobaciones «Estoy bien», avisos, revisión y entrega de prueba con código. **Demo y salida:** modalidades particular y aseguradora ficticia, y exportación ZIP. **Fase final:** asistente de orientación con contenido oficial comprobado (sin IA) y avisos públicos de INCIBE leídos de sus RSS oficiales (`python manage.py sync_incibe`). |
| App de escritorio (`desktop/`) | Electron 45 + React 19 + TypeScript. Los cuatro apartados («Mi legado», «Personas de confianza», «Documentos», «Actividad») con la guía «Tu plan, paso a paso» y, además, «Paquetes recibidos», «Invitaciones recibidas», «Mi servicio», «Necesito orientación», «Avisos de seguridad», «Mi cuenta» y «Ayuda». Pantallas propias para la cuenta de revisión y para la aseguradora. |
| Web (`web/`) | Presentación y descarga. Windows con su SHA-256 en la web local; Linux pendiente de probar en un escritorio real. Publicación en internet: cuando la persona responsable lo decida. |
| Instaladores | Windows: `.exe` NSIS sin firmar, generado y probado en Windows 11 (también con doble clic). Linux: `.deb` (recomendado en Ubuntu/Lubuntu 24.04+) y AppImage, construidos y probados en Debian 12 dentro de Docker; falta un escritorio Linux real. |

## Documentos

- `SPEC.md`: qué se construye, decisiones, permisos, estados de la revisión y la propuesta aprobada del código de entrega (§11 bis).
- `CHECKLIST.md`: mínimos M01-M22, D01-D03 y pruebas, con su estado real y cómo se comprobó.
- `STATUS.md`: qué hay hecho, qué bloquea, la siguiente acción y cómo enseñar la demo.
- `SECURITY.md`: modelo de amenazas, cifrado, claves y límites conocidos.
- `ROADMAP.md`: versiones 2.0 y 3.0 (solo planificación).
- `CLAUDE.md`: reglas de trabajo y comandos.

## Empezar rápido (Windows)

Con el backend ya instalado (ver «Puesta en marcha»), basta con abrir la app: arranca sola el servidor de la versión real, sin ventanas, y lo para al cerrarse. A mano: doble clic en **«Iniciar Legado Digital.cmd»** para la versión real (base de datos propia y vacía, registro de verdad, sin correo) o en **«Iniciar demo.cmd»** para la demo con cuentas ficticias. Después abre la app. Para copias: **«Hacer copia de seguridad.cmd»** y **«Restaurar copia de seguridad.cmd»** (solo restaura en una instalación vacía y lo comprueba todo antes).

## Requisitos

- **Python** 3.12 o posterior (probado con 3.13). En Windows el comando es `python`.
- **Node.js** 22 o posterior (probado con 24) y **pnpm 12** para la app: `npm install -g pnpm@12.21.0`.
- **PostgreSQL** 16 o posterior (probado con 19 en el puerto 5433), con el rol y la base de datos `legado` (`backend/README.md`).

## Puesta en marcha

Probado en **Windows 11** (PowerShell) el 23-11-2026. En Linux los comandos son los mismos, salvo la activación del entorno (`. .venv/bin/activate`).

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
cd backend  &&  .venv\Scripts\python -m pytest          # 173 pruebas
cd desktop  &&  pnpm run typecheck && pnpm test          # 74 pruebas
cd desktop  &&  pnpm run test:e2e                        # 25 en la ventana real (fuera de la vista)
cd desktop  &&  pnpm run test:e2e:teclado                # 7 solo con teclado
cd desktop  &&  pnpm run test:e2e:entrega                # 11: ensayo, preparación, guía, avisos, revisión, entrega, nota, aseguradora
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
docs/               prompt original y texto del PDF
```

## Alcance honesto

- **Solo en local.** La app y su servidor funcionan en el mismo ordenador (el servidor escucha solo en `127.0.0.1`); los datos, los documentos cifrados y el llavero no salen de él. Todas las cuentas usan ese equipo. Con el equipo apagado, las comprobaciones y avisos no avanzan. Recomendado: cifrado del disco y una copia del llavero y de los datos fuera del equipo. Un servidor accesible desde fuera sería otra fase (ver `SPEC.md` §11 quinquies y `SECURITY.md` §5 bis).

- **Datos ficticios.** Pagos, correos y la verificación y entrega por fallecimiento son simulaciones rotuladas; no se cobra ni se envía nada real.
- **Sin entregas por inactividad.** La falta de respuesta nunca entrega información por sí sola: hace falta la aprobación de una revisora.
- **Aseguradora sin acceso.** La aseguradora nunca ve contenido privado.
- **No es un documento legal.** No sustituye un testamento ni es asesoramiento jurídico.
- **Cifrado en el servidor.** Es cifrado en el servidor, **no de extremo a extremo**: el servicio que tiene las claves puede descifrar para quien tiene permiso.
