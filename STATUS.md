# Estado del proyecto

Actualizado: 3 de diciembre de 2026. El detalle de cada mínimo y su evidencia está en `CHECKLIST.md`.

## Resumen de la entrega (29-11-2026)

| | |
| --- | --- |
| **Qué es** | App de escritorio para Windows que organiza el legado digital: inventario con una acción por cuenta, personas de confianza, documentos cifrados en el servidor, paquetes por persona y comprobaciones «Estoy bien» con revisión humana antes de cualquier entrega (de prueba). Demo con datos ficticios y versión real, solo en local. |
| **Pila** | Electron + React + TypeScript · Django + DRF en capas (rutas, controladores, repositorios, servicios, errores) · PostgreSQL. |
| **Metodología de clase** | 37 casos de uso, esquema de pantallas, SPEC §13 (API, errores, sesiones, endpoints, reglas), CLAUDE.md con su formato y harness (hooks, revisor y auditor de seguridad). |
| **Login** | Según el manual: sesiones en servidor con cookie HttpOnly, pruebas escritas antes del código, verificación del correo y MFA (TOTP) opcional. |
| **Pruebas** | `pytest` 333/333 · `pnpm test` 127/127 · `test:e2e` 33/33 · pantallas 9/9 · accesibilidad 59 pantallas sin incumplimientos · teclado 7/7 · real 8/8 · entrega 12/12 · bloqueo 4/4 · arranque 3/3 · web 20/20. |
| **Instalador** | `desktop/release/legado-digital-0.1.0-win-x64.exe` (sin firmar); su SHA-256 está en `docs/notas-version-0.1.0.md`. |
| **Fuera de esta entrega** | Linux (M04), firma de código, publicación en internet y un servidor accesible desde fuera (sin él, la entrega real a otras personas no es posible: ver SPEC §11 quinquies). |

## Pulido de la interfaz (03-12-2026)

Con las skills Hallmark (modo «polish»), Superpowers y las de Emil Kowalski, instaladas en la cuenta de Claude Code de este equipo, no en el repositorio. Se mantiene la estética y el inicio. Detalle en CHECKLIST E16.
- **Instalador:** 127.356.499 bytes, SHA-256 `c8747198c9360a6f6c799d434c381a2c066e301829ac1b44aec12aa174f97a85`, instalado en silencio.
- **Skills:** versiones fijadas y revisadas (Hallmark `04977e1`, Superpowers `22f0b46`, Emil Kowalski `f2a50de`). Sin sus hooks automáticos.

El resto de este documento es el historial detallado de cada etapa.

## Fase actual

**Entrega definitiva (29-11-2026) para Windows.** Fase 1 completa; segunda etapa (D01-D03) hecha. Tareas:

1. Backend Django + PostgreSQL y app Electron que abre su ventana, habla con el backend y explica bien los fallos.
2. **Cuentas con sesión segura e inventario de «Mi legado»** de extremo a extremo (app, API y PostgreSQL), con menú lateral de los cuatro apartados.
3. **Personas de confianza** con invitación por código (sin acceso al legado) e «Invitaciones recibidas», y **logo nuevo «la mano que entrega»**, a partir de la idea de la persona responsable.
4. **Documentos cifrados** (AES-256-GCM en el servidor, llavero separado): subir, listar, descargar idéntico, editar y borrar, con rechazo de tipos y tamaños.
5. (23-11-2026) **Paquetes por destinatario** con mensaje cifrado y selección explícita, vista «Lo que recibiría» y protección contra borrados; **logo definitivo «diario con cierre»**; **propuesta del código de entrega** en SPEC §11 bis, pendiente de aprobación.
6. (23-11-2026) **Comprobaciones «Estoy bien», avisos, revisión y entrega de prueba** con reloj de demostración, planificador idempotente, cuenta de revisión y **código de entrega** (opción 2, aprobada). Las pruebas de la ventana se ejecutan fuera de la vista.
7. (23-11-2026) **Modalidades y aseguradora** (M15, M16), **nota de un solo uso** (24 h, se borra al verse, con ventana de aviso), **exportación ZIP** (M17), **conservación** (M18) y **segunda etapa**: ensayo privado (D01), preparación (D02) y guía portable (D03).

Mínimos: **21 verificados** (M01-M03, M05-M22) de 22; M04 (Linux) queda fuera de esta entrega. D01-D03 verificados. Pruebas: 16 de 16 verificadas.


Entorno de las pruebas de hoy: Windows 11 Home 26H2 (compilación 26300.9974), Python 3.13.14, Node 24.18.0, pnpm 12.21.0 y PostgreSQL 19.0 en el puerto 5433. Proyecto en la carpeta `Documents\legado-digital` de la cuenta de Windows.

## Especificación de clase aplicada (29-11-2026, opción A: se mantiene Django)

A partir de los materiales de clase (CLAUDE.md de ejemplo, manual «Tu primer endpoint REST», manual «Login y sesiones», casos de uso y esquema de pantallas). Entrega para Windows.
- **Documentación:** `docs/casos-de-uso.md` (37 casos con actor, objetivo y excepciones), `docs/esquema-pantallas.svg` (solo organización; no está en la app), SPEC §13 (convenciones, errores, sesiones, endpoints y reglas de negocio) y CLAUDE.md con el formato de clase.
- **Sesiones según el manual:** pruebas escritas antes (`accounts/tests/test_sessions.py`, 17, protegidas) y después el código: sesiones en servidor (`accounts_session`, solo SHA-256 del token), cookie `session` HttpOnly/SameSite=Lax (Secure y `__Host-` fuera de desarrollo), 7 días deslizantes y 30 de máximo, rotación al entrar, cierre primero en el servidor, mismo mensaje exista o no la cuenta y comprobación de `Origin`. Sustituye a knox. En la app, solo el proceso principal guarda y envía la cookie.
- **Formato de error único** `{error, code, fields}` con mensajes exactos y nada interno en un 500.
- **API en capas en todo el servidor:** cada app tiene su `repositories.py` (el filtro por propietario va dentro de la consulta) y ninguna vista consulta directamente; `core/tests/test_arquitectura.py` descubre las apps solas y falla si una vuelve a hacerlo.
- **Campos de auditoría** `created_by`/`updated_by` (además de `created_at`/`updated_at`) en inventario, personas, documentos y paquetes; los rellena el servidor con la sesión.
- **Verificación del correo** (el flujo del manual que faltaba): en «Mi cuenta», con código de un solo uso de 24 horas enviado al buzón de desarrollo; la versión real no envía correos y lo dice.
- **Interfaz:** búsqueda general en la barra superior y tarjetas con cifras en Personas y Documentos. El inicio se mantiene como estaba, a petición de la persona responsable.
- **Harness:** hook al terminar (`revisar-al-terminar.mjs`) con las reglas de autenticación y agente `auditor-seguridad`. Se activa en la siguiente sesión de Claude Code.
- **Pruebas (entrega definitiva):** `pytest` 332/332, `pnpm test` 127/127, `test:e2e` 33/33, `pantallas` 9/9, `accesibilidad` 59 pantallas sin incumplimientos, `teclado` 7/7, `entrega` 12/12, `real` 8/8, `bloqueo` 4/4, `arranque` 3/3, `web:test` 20/20 y `check:huellas` 5/5.
- **Instalador de Windows (entrega definitiva):** 127.356.265 bytes, SHA-256 `a03fb180…868d2c537c`, instalado en silencio. Pie de la versión real sin la frase de simulaciones (decisión de la persona responsable); lo simulado se rotula en «Servicio» y en la revisión.

## Comprobación de contraseñas expuestas (28-11-2026, E11)

Autorizada por la persona responsable (regla 13). Detalle en SECURITY §6 ter.
- **Dónde:** «Revisar una contraseña» en «Mi cuenta» y botón opcional en el registro y al cambiar la contraseña. Nunca automática ni al escribir.
- **Cómo:** primero una lista local propia de patrones obvios, sin conexión (no se usó una lista pública por dudas de origen y licencia). Solo si se pulsa «Comprobar en filtraciones conocidas», Pwned Passwords por rango: el SHA-1 se calcula en el proceso principal de Electron y solo salen 5 caracteres, con relleno. Ni la contraseña ni el hash completo salen del equipo, y el servidor de Legado no interviene.
- **Resultados** con fecha y fuente, sin alarmismo: muy común; aparece en filtraciones (N veces, cambiarla en el servicio original); sin coincidencias (no garantiza nada); no se ha podido comprobar.
- **Pruebas:** `pnpm test` 124/124 (38 nuevas), `test:e2e` 31/31 con respuestas de rango hechas a mano (sin internet), `accesibilidad` 59 pantallas, `pantallas` 9/9, `teclado` 7/7, `real` 8/8, `entrega` 12/12, `bloqueo` 4/4, `pytest` 268/268 y `web:test` 20/20. Una consulta real aparte confirmó que el formato encaja con el servicio.
- **Revisor:** 8 puntos, todos corregidos con su prueba (aviso visible antes de consultar, nombres de botón únicos, respuesta vacía tratada como «no se ha podido comprobar», texto de privacidad que menciona la IP, botón bloqueado si fallaba el puente, límite de lectura real, mensaje para contraseñas demasiado largas y pruebas de resultados antiguos). Segunda pasada: 4 detalles de documentación y texto, corregidos.
- **Harness:** el hook tras editar funcionó en esta sesión (devolvió un error de tipos provocado a propósito).
- **Instalador:** Windows 127.353.817 bytes, SHA-256 `235842fb…0ef2c66`, instalado en silencio.

## Decisión: uso solo en local (28-11-2026)

La app y su servidor funcionan en el mismo ordenador (servidor en `127.0.0.1`). Documentado en SPEC §11 quinquies, SECURITY §5 bis y README, con sus consecuencias: el planificador solo avanza con el equipo encendido, el llavero está en el mismo equipo (se recomienda cifrado de disco y copia del llavero aparte) y las personas de confianza usan ese equipo. Un servidor accesible desde fuera sería otra fase.

## Rediseño «cuaderno de legado» y verificación en dos pasos (28-11-2026)

Encargo de rediseño de la persona responsable (prioridad: que la app no sea sosa) y MFA autorizado (regla 13). «Si no es seguro, no se hace»: Wazuh, la búsqueda de correos en filtraciones y una base propia de filtraciones siguen fuera.
- **Estética (E09):** fuentes incluidas, bienvenida en dos zonas con ilustración e interacción, «Mi legado» con portada compacta, recorrido con la línea del cuaderno y resumen, mismo sistema en el resto. Comprobado a 1366×768, 1366×680, 1920×1080, ventana estrecha y zoom del 125 al 200 %.
- **MFA (E08):** TOTP con QR y códigos de respaldo; ver SECURITY §6 bis. El revisor encontró 7 puntos (renovar códigos sin segundo factor, sesiones previas abiertas, bloqueo solo en memoria, reto reutilizable con parte del hash, coste de Argon2 en los códigos de respaldo, pruebas que faltaban, detalles de la app) y todos están corregidos con su prueba.
- **Harness:** la revisión de pantallas comprueba la bienvenida; la prueba de ventana exige declarar cada operación nueva del puente; las pruebas pulsan los apartados del menú por su nombre exacto.
- **Orientación nueva:** «¿Aparecen sus cuentas en alguna filtración?», dentro de «Sus cuentas y servicios digitales». Solo enlaza a Have I Been Pwned (comprobar un correo y avisos gratuitos) y a INCIBE (contraseñas seguras y el 017); la app no consulta ese servicio ni envía datos (lo comprueba una prueba). Enlaces nuevos comprobados por título el 28-11-2026; la fecha general sigue en el 25-11 porque la web del Ministerio de Justicia no respondió hoy desde aquí.
- **Recuperación asistida (E10, solo demo):** ver SECURITY §6 bis. El revisor encontró 8 puntos y están todos corregidos con su prueba:
  - cancelar y aprobar a la vez;
  - solicitudes que sobrevivían a un cambio de contraseña o de MFA;
  - textos que prometían correo y revisora en la versión real (ahora no se ofrece allí);
  - revisora sin MFA fuera de la demo;
  - solicitudes duplicadas y sin límite por cuenta;
  - espera sin mínimo;
  - textos;
  - accesibilidad del formulario de la revisora.
- **Harness:**
  - El hook no se ejecutaba en Windows: el comando usaba `$CLAUDE_PROJECT_DIR` con sintaxis de Bash. Ahora es un `node -e` que funciona en cualquier consola, probado en Bash y cmd.
  - Los hooks se cargan al iniciar la sesión: los cambios de hoy se aplican desde la próxima sesión abierta en esta carpeta. Mientras tanto, el hook se ha ejecutado a mano tras cada cambio.
  - La función TOTP de las pruebas está ahora en `tests/e2e/helpers.mjs`.

## Portada e identidad visual (27-11-2026, noche)

Petición: la app resultaba sosa al entrar. Autocrítica de la idea: una página de inicio aparte añadiría un clic y un quinto apartado (regla 3), así que la portada es la parte de arriba de «Mi legado» y la pantalla de acceso. El tono es sereno (diario, sobre, llave, corazón), sin motivos fúnebres ni emojis, y los iconos siempre van con texto. El icono de la app no cambia.
- **Portada de «Mi legado»:** saludo con el nombre, frase según el progreso, anillo de progreso (`role=progressbar` con `aria-valuetext`), ilustración del diario en SVG propio e insignia con icono para cada paso.
- **Iconos propios** (`desktop/src/renderer/icons.tsx`): en el menú, en los títulos de los cuatro apartados y en las acciones principales (añadir, subir, preparar paquete, «Estoy bien», bloquear).
- **Acceso:** presentación con la ilustración y el lema de `config/brand.json`. «Soy nuevo» pasa a «Es mi primera vez».
- **Harness:**
  - Las pruebas que fallan detienen la construcción.
  - El USB excluye `.env*`, claves y bases locales.
  - Nuevo sensor `npm run check:huellas`: falla si una huella no coincide o si no ha podido comprobar nada.
  - Nueva skill `interfaz` con las convenciones visuales.
  - Se prohíbe escribir en los archivos de secretos.
- **Revisor:** detectó 8 puntos, todos corregidos o anotados:
  - una prueba que iba a fallar;
  - pruebas fallidas que no detenían la construcción;
  - falsos verdes del sensor de huellas;
  - filtro de secretos del USB;
  - contraste justo del rótulo «Tu plan»;
  - nombre accesible de la portada;
  - la prueba de bloqueo no buscaba el saludo;
  - documentación pendiente.

## Autocrítica full stack y UX/UI (27-11-2026, noche)

Diagnóstico de 8 hallazgos; aplicados 4, cada uno con su sensor. Revisado después por el subagente `revisor`.
- **Exportación completa:** el ZIP incluía solo los 500 movimientos más recientes del historial; ahora va entero (`test_history_is_complete`, que falla con el código anterior). «Actividad» indica que muestra los 100 más recientes.
- **Menú lateral:** a 1366×768 «Bloquear ahora» y «Cerrar sesión» quedaban ocultos. Ahora el menú cabe y la cuenta queda fija al pie, sin tapar el foco del teclado (WCAG 2.4.11). Lo comprueba `test:e2e:pantallas` a 1366×768 y 1366×680.
- **«Tu plan» compacto:** los pasos hechos ocupan una línea y su acción es un enlace; solo los pendientes llevan botón. El inventario se ve antes (comprobado en `test:e2e`).
- **Acciones que no se deshacen** (eliminar, revocar) con estilo propio en todos los apartados (contraste 5,26:1; `test:e2e:accesibilidad` 58 pantallas, 0 incumplimientos).
- **Harness:** la prueba «entrega» fallaba desde Git Bash porque Python escribía en cp1252 («revisi�n»); `tests/e2e/helpers.mjs` fuerza UTF-8. No era un fallo de la app.
- Etiqueta «Demo» del encabezado retirada por decisión de la persona responsable; el pie sigue indicando que es una demostración con datos ficticios y las simulaciones siguen rotuladas (regla 7). Sin aplicar: la entrada de «Avisos» es larga. Límite anotado: la exportación se monta en memoria (documentos incluidos); para cuentas muy grandes convendría escribir el ZIP en un archivo temporal.

## Interfaz revisada (27-11-2026)

- Menú agrupado y plegable en ventanas estrechas, cabecera fija, contenido centrado, pie fino; «Mi legado» con progreso real y «Continuar mi plan»; orientación con «Por dónde empezar» destacado; avisos con «Qué hacer» destacado. Validado a varios tamaños y zooms (`test:e2e:pantallas`).

## Segunda iteración de calidad (26-11-2026)

- **El servidor arranca solo** al abrir la app (Windows, sin ventanas) y se para al cerrarla.
- **Bloqueo:** tras 10 minutos sin uso, al bloquear Windows o con «Bloquear ahora»; se desbloquea con la contraseña y 5 fallos cierran la sesión.
- **Búsqueda privada:** el texto que buscas en el inventario ya no sale en las peticiones ni en la consola del servidor.
- **Prueba intermitente:** 1 fallo en 9 ejecuciones completas, sin reproducirse en las 6 últimas; `pytest` ahora lista siempre el nombre de cualquier prueba fallida (`-rfE`) para localizarla si vuelve.

## Revisión de calidad (26-11-2026)

- **Copias de seguridad:** «Hacer copia de seguridad.cmd» y «Restaurar copia de seguridad.cmd» (`backup_create` / `backup_restore`), verificadas con huellas y descifrado; la restauración nunca sobrescribe datos.
- **Sin conexiones externas por defecto:** el arranque ya no consulta INCIBE; solo «Actualizar ahora» lo hace. En Compose, el servicio `avisos` es opcional (`--profile avisos`).
- **Recuperación explicada con honestidad** en «Ayuda»: con código, sin código (el administrador local usa `manage.py changepassword`) y lo irrecuperable (llavero perdido sin copia).
- **Corregido:** en los `.cmd`, `call` después de `chcp 65001` no encontraba el archivo y el servidor habría arrancado en modo demo.

## Cómo usar la versión definitiva (25-11-2026)

1. Abre la app **Legado Digital**: en Windows arranca sola su servidor (sin ventanas) y lo para al cerrarse. Si prefieres hacerlo a mano, «Iniciar Legado Digital.cmd» sigue disponible. La primera vez crea la base de datos `legado_real`, vacía, y su llavero en `backend/var/real/llavero` (haz una copia aparte).
2. Abre la app **Legado Digital** y pulsa «Soy nuevo». Guarda el **código de recuperación** que aparece (en Bitwarden, KeePassXC o en papel).
3. Sigue la bienvenida y la guía «Tu plan, paso a paso».
4. Para enseñar la demo con datos ficticios, cierra esa ventana y usa **«Iniciar demo.cmd»** (las dos usan el puerto 8000: una cada vez).

Sigue simulado y rotulado: los pagos y la comprobación de un fallecimiento. Sin correo: las invitaciones se comparten con un código y la cuenta se recupera con el código de recuperación. Las entregas solo se pueden probar en la demo.

## Fase final (25-11-2026)

- **Asistente «Necesito orientación» (E01):** conversación guiada sin IA con 11 temas de contenido oficial comprobado, enlaces y lista de trámites guardada.
- **Avisos de seguridad de INCIBE (E02):** lectura de los dos canales RSS oficiales (`python manage.py sync_incibe`, o «Actualizar ahora» en la app), con fuente, enlace, estado de cada canal y «relevancia posible».
- **Repaso de coherencia de la interfaz:** menú agrupado, cabeceras con su explicación, un solo verbo para borrar y textos sin «demo» en la versión real.
- **KeePassXC** junto a Bitwarden como gestor recomendado; **guía «Tu plan, paso a paso»**; **«Mi cuenta»** y **«Ayuda»**.

## Pasada de calidad (24-11-2026)

- **Guía «Tu plan, paso a paso» (25-11-2026):** arriba de «Mi legado», la idea en un párrafo y 6 pasos con su estado real y un botón a cada sitio.
- **«Mi cuenta» y «Ayuda» (25-11-2026, SPEC D-06):** cambiar nombre y contraseña, ver las sesiones abiertas y cerrarlas todas; ayuda con los apartados, lo simulado y el uso con teclado. Para todos los tipos de cuenta.
- **Accesibilidad:** auditoría automática con axe-core de 39 pantallas (`pnpm run test:e2e:accesibilidad`): 0 incumplimientos tras corregir la jerarquía de títulos en «Paquetes», «Preparación» y el formulario de paquete. Recorridos con teclado y foco visible ya probados (T13). Sin animaciones; contraste de la paleta comprobado (`npm run design:contrast`).
- **Rendimiento:** las listas no hacen una consulta por elemento (prueba nueva). Corregidas «Paquetes» y los casos de la revisora. El código de la interfaz pesa unos 300 KB.
- **Errores:** tiempo de espera de 10 s en la API (120 s en subidas y descargas) y un mensaje claro para cada tipo de fallo (sin conexión, sesión caducada, permiso, conflicto, demasiados intentos, servidor).
- **Pruebas sin molestar:** las pruebas en segundo plano ya no abren el navegador del sistema (anotan el enlace).

## Qué existe

| Pieza | Estado | Comprobado con |
| --- | --- | --- |
| Web de presentación y descarga (`web/`) | Hecha. Todas las funciones de la primera etapa y D01-D03 aparecen como «Disponible en la demo», cada una con su fila verificada de `CHECKLIST.md`. Descarga de Windows activa con su SHA-256. Logo «diario con cierre». | `npm run web:test` 20/20. |
| Identidad visual (`design/`, `config/brand.json`) | **Logo «diario con cierre»** (23-11-2026, definitivo): agenda personal con corazón en la tapa y cierre con cerradura. Generador preparado para Windows. | `check_contrast.py --check`, revisión a 32-1024 px y en una sola tinta. |
| Backend (`backend/`) | Configuración por entorno, API solo JSON con denegación por defecto, errores sin detalles, cabeceras de seguridad, `health`. **Cuentas** (`accounts/`), **inventario** (`inventory/`), **personas de confianza e invitaciones** (`people/`), **registro de actividad** sin contenido, con historial por cuenta (`core.AuditEvent.owner`), y `seed_demo` (Ana con Luis aceptado y Marta sin invitar). **Documentos** (`documents/`): cifrado AES-256-GCM con clave por documento, llavero en `var/llavero/` (`create_keys`), archivos en `var/documentos/`, validación por contenido y límite de 20 MB. **Paquetes** (`packages/`): destinatario, mensaje cifrado y selección; lo incluido queda protegido contra borrado. **Continuidad** (`continuity/`): plan de comprobaciones, casos con su máquina de estados, avisos idempotentes, revisión, concesiones fijadas y código de entrega; reloj de demo y planificador como comandos. | `pytest` 230/230, `check` sin avisos, `check --deploy` (solo W021). |
| App de escritorio (`desktop/`) | Conexión con el servidor; acceso, registro y recuperación; menú lateral con los cuatro apartados y «Invitaciones recibidas»; «Mi legado» (inventario y paquetes), «Personas de confianza», «Documentos» y «Actividad» («Estoy bien») completos; «Paquetes recibidos» con código; «Casos de revisión» para la cuenta de revisión (selector y «Guardar como» nativos en el proceso principal); «Actividad» con el historial. Token solo en el proceso principal, cifrado con `safeStorage`. | `pnpm test` 124/124; `test:e2e` 31/31 y `test:e2e:entrega` 12/12 en la ventana real, fuera de la vista. |
| Instalador Windows | `pnpm run dist:win` → `legado-digital-0.1.0-win-x64.exe` (NSIS, 127 MB, sin firmar), con todas las funciones. | Vigente (28-11-2026, con la comprobación de contraseñas): 127.353.817 bytes, SHA-256 `235842fb7d2a46a041cb63f49a75e40f3792d4713baf7b745334c638e0ef2c66`, instalado en silencio (código 0, `app.asar` idéntico al probado). Primera versión: Generado el 23-11-2026 con todo lo de hoy: 121.401.212 bytes, SHA-256 `d7518e511bf34af146bc87fc94786b1b457c23ce1c4684ac8a82fe40064ea1fa`. **No se ha abierto** porque la prueba del paquete abre la app en pantalla. Instalado en silencio (`/S /currentuser`) el 23-11-2026: código 0, y `app.asar` y el `.exe` instalados son idénticos (SHA-256) a los de `win-unpacked`, la misma construcción que pasó las pruebas. |

## Cómo probarlo

Con Docker, todo el servidor de una vez: `docker compose up -d --build --wait` y `docker compose exec backend python manage.py seed_demo` (ver `README.md`). Sin Docker:


1. Backend: en `backend/`, `.venv\Scripts\python manage.py runserver 127.0.0.1:8000`.
2. Cuentas ficticias (una vez): `.venv\Scripts\python manage.py seed_demo`. La contraseña común queda en `backend/var/cuentas-demo.txt`.
3. App: en `desktop/`, `pnpm start`, o la app instalada.
4. Para recuperar una contraseña, el mensaje con el código queda en `backend/var/correo-desarrollo/`.

## Qué no existe todavía

Firma de código del instalador y publicación en internet (en espera por decisión de la persona responsable). Lo de `ROADMAP.md` (2.0 y 3.0) no se implementa en esta demo.

## Decisiones de esta tarea

- **Tokens (SPEC T-01 ajustada):** un solo token opaco de `django-rest-knox` 5.1.1, en lugar de dos (acceso y refresco). Se guarda solo como hash, se renueva al usarse (caduca tras 2 h sin uso), nunca dura más de 7 días y se revoca al cerrar sesión. Cubre lo que pide el prompt (duración limitada, revocación y nada en texto plano) sin escribir un protocolo propio. La versión 6.0.0 se descartó por tener 2 días (regla de los 7 días).
- **Base de datos de la demo:** al cambiar al usuario propio (`accounts.User`) queda una tabla `auth_user` vacía de la primera migración. No molesta. Si se rehace la base de datos desde cero, desaparece.
- Las pruebas de la ventana usan sus propias bases de datos (`legado_e2e`, `legado_e2e_ventana`, `legado_e2e_teclado`); no tocan la de la demo.

## Bloqueos y límites registrados

- **Windows (M03):** resuelto el 23-11-2026: la persona usuaria instaló la app con doble clic sin errores y funciona. El instalador no está firmado: SmartScreen pide «Más información» → «Ejecutar de todas formas».
- **Publicar en internet:** el `.exe` (unos 127 MB) no va en el repositorio. La descarga funciona en la web local; publicarla en internet (por ejemplo, release de GitHub) queda en espera hasta que todo esté terminado, por decisión de la persona responsable.
- **Límites de intentos:** se guardan en la memoria del proceso del servidor; con varios procesos habría que usar una caché compartida.
- `pnpm audit`: 1 aviso moderado (minimatch) dentro de `electron-builder`, herramienta de construcción que no va dentro de la app.

## Siguiente acción

Decisiones de la persona responsable (26-11-2026): el código está en un **repositorio privado de GitHub** en la cuenta `miriamsec` (`miriamsec/legado-digital`, traspasado el 26-11-2026; Miriam-Morillas queda como colaboradora); los instaladores no se suben. **No se compra certificado de firma**: el instalador seguirá mostrando el aviso de SmartScreen.


Lo que falta depende de decisiones o medios externos:

1. **Publicar en internet:** la descarga funciona en la web local (M02). Decisión de la persona responsable (23-11-2026): **no se publica en GitHub ni en otro sitio hasta que todo esté terminado al 100 %**. Entonces se subirá el `.exe` con su SHA-256 (por ejemplo, como release de GitHub) y la web enlazará esa dirección.

**Cómo enseñar la demo de entrega** (servidor arrancado con `DEMO_MODE=true`):
1. En `backend/`, ejecuta `python manage.py demo_clock --advance-days 31` y después `python manage.py run_scheduler`.
2. Repite tres veces lo mismo con `--advance-days 8`, hasta llegar a «revisión pendiente».
3. En la app, con `revisora@demo.legado.test`: «Tomar el caso» y «Aprobar».
4. Vuelve a ejecutar `demo_clock --advance-days 3` y `run_scheduler`.
5. Luis abre «Paquetes recibidos» con el código que llega al buzón de desarrollo.

## Demo de entrega preparada (23-11-2026)

- **El caso de Ana:** en la base de datos de la demo, el reloj está adelantado (fecha de la demo: 17/01/2027) y el caso de Ana está en **«revisión pendiente»** con sus avisos.
- **El paquete «Para Luis»:** lleva la carta, el álbum y una nota de un solo uso sobre el acceso de emergencia de Bitwarden.
- **Para que la entrega llegue sola:** hay que tener en marcha el planificador cada 20 s y sin espera. En `backend/`, con `DEMO_MODE=true` y `CONTINUITY_DELIVERY_WAIT_DAYS=0`, ejecuta `python manage.py run_scheduler --loop 20`.
- **Los pasos en la app:**
  1. Entra como `revisora@demo.legado.test` y pulsa «Tomar el caso» y «Aprobar (simulación)».
  2. En unos 20 s se entrega.
  3. Entra como `luis@demo.legado.test` y abre «Paquetes recibidos». El código de entrega está en el mensaje más reciente de `backend/var/correo-desarrollo/`.
- **Para volver a empezar:** entra como Ana y pulsa «Estoy bien»; el caso se cancela. Después repite la preparación.
- **Las pruebas ya no tocan esta base de datos:** cada una usa la suya (`legado_e2e`, `legado_e2e_ventana` y `legado_e2e_teclado`).

## Cómo retomar

Lee `CLAUDE.md`, `SPEC.md`, `CHECKLIST.md` y este archivo. Comandos en `CLAUDE.md`; puesta en marcha en `backend/README.md` y `desktop/README.md`.
