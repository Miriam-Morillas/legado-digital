# Aplicación de escritorio (Electron + React + TypeScript)

Estado: segunda tarea de la fase 1 hecha.

- **Ventana y conexión:** la app abre su propia ventana y comprueba el servidor cada 15 segundos. Si no está disponible, explica qué pasa.
- **Cuentas:** permite iniciar sesión, crear una cuenta y recuperar la contraseña.
- **Apartados:** tiene un menú lateral con los cuatro apartados. «Mi legado» funciona por completo (añadir, buscar, filtrar, editar y eliminar) y «Actividad» muestra el historial de la cuenta. «Personas de confianza» y «Documentos» dicen claramente que aún no están disponibles.

Lo que falta está en `../CHECKLIST.md`.

**Sesión:** el token solo existe en el proceso principal. Se guarda cifrado con `safeStorage` en `session.bin`, dentro de la carpeta de datos de la app, y la interfaz nunca lo recibe. En Linux sin llavero no se guarda en disco y la app lo avisa.

**Seguridad de la interfaz:** la interfaz no tiene red. Pide operaciones concretas por IPC (`src/preload/preload.ts`) y el proceso principal valida cada dato antes de llamar a la API (`src/main/validate.ts`).

## Requisitos

- Node.js 22 o posterior.
- **pnpm 12** (no npm). Instalación única: `npm install -g pnpm@12.21.0`. La versión exacta está en `packageManager` de `package.json`.
- Para conectar: el backend en marcha (ver `../backend/README.md`).

## Uso

```bash
pnpm install
```

```bash
pnpm start
```

La dirección del backend se configura con `LEGADO_BACKEND_URL` (por defecto `http://127.0.0.1:8000`). Se acepta `http://` solo en el propio equipo (`localhost`, `127.0.0.1`, `[::1]`); fuera de él hay que usar `https://`. Las direcciones con usuario, contraseña, parámetros o fragmentos se rechazan.

## Pruebas

```bash
pnpm run typecheck
```

```bash
pnpm test
```

Prueba de la ventana real (T14, T01, M08). Arranca y para el backend por su cuenta, así que necesita `../backend/.venv` y PostgreSQL. Usa una carpeta de datos temporal (`LEGADO_USER_DATA_DIR`, solo en desarrollo) y crea una cuenta ficticia nueva en cada ejecución. En Linux sin pantalla, anteponer `xvfb-run -a`:

```bash
pnpm run test:e2e
pnpm run test:e2e:entrega          # entrega completa, D01-D03, aseguradora y exportación
pnpm run test:e2e:teclado          # recorridos solo con teclado
pnpm run test:e2e:bloqueo          # bloqueo por inactividad (LEGADO_LOCK_SECONDS, solo en desarrollo)
pnpm run test:e2e:real             # versión real: registro, código de recuperación, invitación por código
pnpm run test:e2e:accesibilidad    # axe-core (WCAG 2.2 A/AA) en 39 pantallas, con las cuatro cuentas de la demo
```

Todas abren la ventana fuera de la vista (`LEGADO_E2E_BACKGROUND`, solo en desarrollo): no aparece en la pantalla ni en la barra de tareas, y los enlaces externos se anotan en vez de abrir el navegador. Con `E2E_SHOW=1` se ve la ventana. Cada una usa su propia base de datos.

## Instaladores

```bash
pnpm run dist:linux
```

Genera `release/legado-digital-<versión>-linux-x86_64.AppImage` y `release/legado-digital-<versión>-linux-amd64.deb`. En Ubuntu/Lubuntu 24.04 o posterior usa el `.deb` (`sudo apt install ./…deb`): instala el perfil de AppArmor sin el que Electron no puede usar el sandbox desde un AppImage. Hay que construirlo en Linux (en Windows sirve un contenedor de Docker).

En Windows (SPEC T-10):

```bash
pnpm run dist:win
```

Genera `release/legado-digital-<versión>-win-x64.exe` (NSIS, por usuario, sin administrador) y `release/win-unpacked/`. No está firmado: SmartScreen pide «Más información» → «Ejecutar de todas formas». Instalación sin ventanas: `legado-digital-0.1.0-win-x64.exe /S /currentuser`. Probado en Windows 11 el 22-11-2026.

Nota: Electron 45 no descarga su ejecutable al instalar (no hay script de instalación), sino la primera vez que se usa (`pnpm start`, `test:e2e`), desde GitHub y comprobando el SHA-256 de `node_modules/electron/checksums.json`.

Prueba del artefacto empaquetado (abre el AppImage o el `.exe` instalado, conecta con el backend y comprueba la desconexión):

```bash
xvfb-run -a node tests/e2e/packaged.e2e.mjs release/legado-digital-0.1.0-linux-x86_64.AppImage
```

En Windows, tras instalar: `node tests/e2e/packaged.e2e.mjs "%LOCALAPPDATA%\Programs\Legado Digital\Legado Digital.exe"` (en PowerShell, `"$env:LOCALAPPDATA\Programs\Legado Digital\Legado Digital.exe"`).

Los iconos salen de `../design/icons/` y los colores de `../config/brand.json` (no hay copias).

## Dependencias (pnpm)

Se usa pnpm en lugar de npm por dos protecciones de la cadena de suministro, configuradas en `pnpm-workspace.yaml` y comprobadas el 22-11-2026:

- **Scripts de instalación bloqueados por defecto.** Ninguna dependencia ejecuta código al instalarse salvo que se apruebe en `allowBuilds`. Ahora mismo no hace falta aprobar ninguna; `electron-winstaller` está denegado porque no se usa.
- **Versiones con al menos 7 días** (`minimumReleaseAge`). pnpm rechaza versiones recién publicadas; así se probó, rechazando Electron 45.4.1 y Vitest 5.1.1 (3-4 días). Por eso se fijan Electron 45.3.2 y Vitest 5.1.0.

Además, pnpm no deja usar paquetes que no estén declarados en `package.json`. Todas las dependencias son de desarrollo: React se empaqueta con Vite y el proceso principal solo usa Electron y Node, así que el instalador no lleva `node_modules`.

Para añadir una dependencia: `pnpm add -D --save-exact paquete@versión`. Si pnpm avisa de scripts ignorados, revisa qué hacen antes de aprobarlos con `pnpm approve-builds`.

`pnpm audit` muestra un aviso moderado (minimatch, denegación de servicio con patrones) dentro de `electron-builder`. Es una herramienta de construcción y no va en la app.

## Seguridad (SECURITY.md, sección 6)

- Renderer sin Node, con `contextIsolation`, `sandbox` y `webSecurity`; `app.enableSandbox()` para todos los procesos.
- La interfaz se sirve desde un protocolo propio (`app://legado`) y no desde `file://`, con CSP `default-src 'none'` y `connect-src 'none'`: **el renderer no puede hablar con la red**. Solo el proceso principal consulta el backend, sin seguir redirecciones y sin cookies.
- Preload mínimo y congelado (`window.legado.checkBackend`, `window.legado.appInfo`). El proceso principal comprueba que cada mensaje IPC viene de `app://legado`.
- Navegación, redirecciones, ventanas nuevas y `<webview>` bloqueados; los enlaces `https://` se abrirían en el navegador del sistema. Todos los permisos del navegador se deniegan.
- Fusibles de Electron en el paquete: `RunAsNode`, `NODE_OPTIONS`, `--inspect` y los privilegios extra de `file://` desactivados; integridad del ASAR y carga solo desde el ASAR activadas.
- Pendiente para la siguiente tarea: tokens (SPEC T-01) guardados en el proceso principal con `safeStorage`.

Nota de pruebas: en contenedores que solo pueden ejecutarse como root, Chromium exige `--no-sandbox`, que desactiva el sandbox del sistema operativo. Las pruebas solo lo añaden si se ejecutan como root; en ese caso la app no llama a `app.enableSandbox()`, porque si no, no arrancaría. El `sandbox: true` de la ventana se mantiene siempre.
