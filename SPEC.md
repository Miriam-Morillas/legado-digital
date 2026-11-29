# Legado Digital: especificación de la primera versión (demo)

Documento de partida, 21 de noviembre de 2026. Nombre **provisional**: la marca definitiva está pendiente de elegir y comprobar.

Este documento describe lo que se va a construir. Del backend y de la aplicación de escritorio solo existe la base de la fase 1 (comprobación de salud y ventana conectada); lo que sí existe está en `STATUS.md`. El estado de cada requisito está en `CHECKLIST.md`.

Etiquetas de origen que se usan en todo el documento:

- **[PDF]** requisito del PDF original de una página (`docs/proyecto-app.txt`).
- **[C]** decisión confirmada por la persona responsable del proyecto (conversación y `docs/Prompt_Claude_Code_Legado_Digital.md`).
- **[T]** decisión técnica propuesta aquí. Se valida al instalar las dependencias reales y se puede cambiar si se justifica.

## 1. Producto

Legado Digital permite organizar la información de la vida digital de una persona y preparar instrucciones y contenidos para personas de confianza. [PDF]

Permite: inventario de cuentas, servicios y elementos digitales; personas de confianza y destinatarios; documentos y mensajes y paquetes por destinatario; comprobaciones periódicas de actividad con avisos y revisión; exportación de la información; y condiciones claras de conservación si el usuario deja de pagar o el servicio cierra. [PDF]

Dos vías de acceso: contratación directa por particulares (cuota anual) e inclusión por una aseguradora en una póliza. La aseguradora no puede consultar el contenido privado. La inactividad nunca entrega información por sí sola. Las instrucciones orientan a los familiares: no sustituyen un testamento ni transfieren bienes automáticamente. [PDF]

Enfoque propio: **preparar, comprobar y mantener un plan de continuidad digital comprensible para cada destinatario**. [C] La idea general, los destinatarios y el modelo con aseguradoras ya existen en el mercado: no se presentan como invenciones del proyecto ni se afirma superioridad sobre otros servicios. [C]

### Lo que no es

No es un testamento, ni asesoramiento jurídico, ni un gestor de contraseñas. No transfiere bienes ni cuentas. No verifica fallecimientos reales en esta demo. No es cifrado de extremo a extremo (ver sección 9).

## 2. Alcance de la primera versión

Tres piezas conectadas. [C]

| Pieza | Qué es | Qué no incluye |
| --- | --- | --- |
| Web pública | Presentación del servicio y descarga de la app. Estática, sin JavaScript. | Panel de gestión, registro de usuarios, acceso a documentos, formularios que envíen correos. |
| App de escritorio | Ventana propia para Windows. Contiene la gestión del legado, el registro y el acceso a las cuentas de prueba. | PostgreSQL, Python ni Node para el usuario final. |
| Backend | Django + API + PostgreSQL. Autenticación, permisos, persistencia, almacenamiento privado, actividad y flujos de demostración. | Pagos reales, correo externo real, dominio, hosting o certificados de firma. |

**Real y verificable:** almacenamiento, cifrado, autorización, persistencia, planificador y exportación.
**Simulado y rotulado como tal:** pagos y renovaciones, correos externos, verificación y entrega por fallecimiento. Una simulación recorre el flujo completo en el entorno de prueba pero nunca concede acceso sin autorización en el backend. [C]

Todos los datos son ficticios. No se envían mensajes reales ni se contratan servicios.

## 3. Decisiones

| ID | Decisión | Origen |
| --- | --- | --- |
| D-01 | Nombre «Legado Digital», provisional. Centralizado en `config/brand.json`; no se afirma disponibilidad de marca ni dominio. | [C] |
| D-02 | La web solo presenta y ofrece la descarga; el legado se gestiona únicamente desde la app. | [C] |
| D-03 | App de escritorio para Windows, con ventana e icono propios. | [C] |
| D-04 | React y TypeScript (interfaz), Django (backend) y PostgreSQL (datos, también en la demo integrada). | [PDF] [C] |
| D-05 | Electron para empaquetar la app y reutilizar React y TypeScript. | [C] |
| D-06 | Cuatro apartados: «Mi legado», «Personas de confianza», «Documentos» y «Actividad». Ajustes, ayuda, cuenta y paquetes recibidos como opciones secundarias. | [PDF] [C] |
| D-07 | Estética cálida (crema, terracota) con azul eléctrico, tranquila y profesional. Paleta en `config/brand.json`. | [C] |
| D-08 | Primero los mínimos M01-M22 verificados; después D01-D03; después una pasada de calidad. | [C] |
| D-09 | Backend común accesible por URL configurable. En desarrollo, local. La web no sustituye el backend. | [C] |
| T-01 | **Sustituida el 29-11-2026 por §13.2 (sesiones en servidor con cookie HttpOnly, manual de clase).** Antes: **autenticación de Electron (implementada el 22-11-2026):** un token opaco de `django-rest-knox` 5.1.1 por sesión, guardado solo como hash en PostgreSQL. Caduca tras 2 h sin uso (se renueva al usarse), nunca dura más de 7 días (comprobación propia en `accounts/auth.py`, porque knox no lo cortaba), máximo 10 sesiones por cuenta y se revoca al cerrar sesión o al restablecer la contraseña. Vive en el proceso principal de Electron, cifrado con `safeStorage` (DPAPI en Windows, llavero en Linux; sin almacén seguro solo en memoria y con aviso); el renderer nunca lo lee. Se descartan JWT sin lista de revocación y un protocolo propio de refresco. No hay panel de administración ni cookies de sesión. | [T] |
| T-02 | **Cifrado:** AES-256-GCM con la biblioteca `cryptography`, clave por objeto derivada con HKDF a partir de una clave maestra con identificador, nonce aleatorio de 96 bits y formato versionado. Datos asociados autenticados: tipo de objeto, id y propietario, para que un cifrado no se pueda trasladar a otro registro. Detalle en `SECURITY.md`. | [T] |
| T-03 | **Planificador:** comando de gestión de Django en un proceso propio (servicio del Compose) con intervalos configurables, bloqueo de filas (`SELECT … FOR UPDATE SKIP LOCKED`) y restricciones únicas para que repetirlo no duplique avisos, revisiones ni entregas. Sin Celery ni Redis en el MVP. | [T] |
| T-04 | **Reloj de demostración (implementado el 23-11-2026 en `continuity/clock.py`; comandos `demo_clock` y `run_scheduler`):** una abstracción `Clock` con desplazamiento guardado en base de datos. Solo se puede modificar con `DEMO_MODE=true`, desde un comando de gestión o un endpoint restringido a personal técnico; `check --deploy` debe fallar si `DEMO_MODE` está activo en el perfil de publicación. | [T] |
| T-05 | **Entrega fija:** al entregar, se crea una concesión con una lista inmutable de (documento, versión). Añadir o editar documentos después no amplía lo que ve el destinatario. Un documento con una concesión activa no se puede borrar; hay que revocarla antes. | [T] |
| T-06 | **Un elemento, una acción:** cada elemento del inventario tiene una única acción prevista (`conservar`, `solicitar_cierre`, `mantener_sin_compartir` o `sin_decidir`) y un responsable opcional. Un solo campo hace imposible una decisión doble. | [T] |
| T-07 | **Flujo de ejecución:** Docker Compose para Django, PostgreSQL, volúmenes privados (datos, archivos cifrados, claves por separado), planificador y buzón de desarrollo. | [T] |
| T-08 | **API:** Django REST Framework con permisos por objeto y denegación por defecto. | [T] |
| T-09 | **Pruebas:** `pytest` para el backend, pruebas de interfaz con Playwright y comprobación de la ventana de Electron con Playwright o procedimiento manual reproducible. Validado el 22-11-2026: `pytest` + `pytest-django`, `vitest` para la lógica de la app, Playwright `_electron` para la ventana en desarrollo y Playwright por CDP para el paquete (los fusibles desactivan `--inspect`). | [T] |
| T-10 | **Windows:** el instalador se construye en un ejecutor nativo de Windows (CI). Un script de empaquetado o un CI escrito no equivalen a un instalador generado ni probado. | [T] 26-11-2026: el código está en un **repositorio privado de GitHub** (decisión de la persona responsable); el flujo `.github/workflows/instaladores.yml` solo se ejecuta a mano y no se ha ejecutado. Sin certificado de firma: no se va a comprar. |
| T-11 | **Web:** generador estático propio sin dependencias (`web/build.mjs`), sin JavaScript en las páginas y con el estado de cada función leído de `web/data/features.json`. Ya implementado. | [T] |

## 4. Arquitectura

```text
  Web estática (web/dist)            App de escritorio (Electron + React/TS)
  presentación y descarga                  │  HTTPS (URL configurable)
         │ enlaces a releases.json         ▼
         └──────────────────────►  Backend Django + API (DRF)
                                           │
                    ┌──────────────────────┼───────────────────────┐
                    ▼                      ▼                       ▼
              PostgreSQL         Almacenamiento privado       Llavero de claves
          (metadatos, estados)   (archivos cifrados,          (fuera de repo, BD
                                  fuera de rutas públicas)     y archivos cifrados)
                    ▲
                    └── Planificador (proceso propio, funciona con la app cerrada)
```

Estructura del repositorio:

```text
config/    marca y paleta (fuente única)
design/    logo, iconos, contraste y scripts que los generan
web/       generador de la web, datos, pruebas
backend/   Django + DRF (base de la fase 1)
desktop/   Electron + React/TypeScript (ventana conectada al backend)
docs/      prompt original y texto del PDF
```

## 5. Roles y permisos

Denegación por defecto. Todo se comprueba en el backend, objeto por objeto: ocultar botones no protege nada. Se prueba con solicitudes directas a la API cambiando identificadores.

| Rol | Qué es | Puede | No puede |
| --- | --- | --- | --- |
| Titular | Usuario que contrata. | CRUD de su inventario, documentos y paquetes; invitar y revocar personas; confirmar actividad; ver y cancelar su proceso; exportar lo suyo; ensayo de un paquete (D01). | Ver datos de otro titular. |
| Persona invitada | Contacto con invitación pendiente o aceptada. | Aceptar o rechazar su invitación. | Leer el legado. Aceptar una invitación **no** da acceso. |
| Destinatario | Usuario autenticado y vinculado a un contacto mediante una invitación validada. Escribir un correo ajeno no basta. | Ver, tras una entrega autorizada, solo el paquete y la versión que le corresponden; generar la guía de eso (D03). | Aprobar su propia solicitud. Ver paquetes de otros. |
| Revisor | Usuario con rol de revisión. | Ver los datos mínimos del caso; tomar, aprobar o rechazar; registrar evidencia ficticia. | Ver inventarios, documentos o mensajes. Revisar un caso del que es titular o destinatario. |
| Representante de aseguradora | Usuario de una organización aseguradora. | Ver referencia y estado de activación de los servicios de **su** organización. | Inventarios, archivos, paquetes, mensajes, claves, exportaciones, aprobar entregas, ver otra organización. |
| Sistema | Planificador, sin cuenta de usuario. | Crear avisos, abrir casos de revisión, ejecutar la entrega de una aprobación vigente. | Aprobar casos ni leer contenido para fines distintos de la entrega. |

Las cuentas de demostración (dos titulares, destinatarios, un revisor y un representante de aseguradora) las crea un comando explícito e idempotente y no existen en el perfil de publicación.

## 6. Modelo de datos

Tablas separadas para: usuarios; organizaciones; contratos de servicio (modalidad, referencia, estado); elementos del inventario; contactos e invitaciones; vínculos de destinatario; documentos (y versiones); paquetes y sus elementos; comprobaciones de actividad; avisos; casos de continuidad; evidencias de revisión; concesiones de acceso y sus elementos; eventos de auditoría; y desplazamiento del reloj de demo.

Campos de auditoría (29-11-2026): elementos del inventario, personas de confianza, documentos y paquetes guardan `created_at`, `updated_at`, `created_by` y `updated_by`. Los dos últimos los pone el servidor con la cuenta de la sesión (no se pueden enviar desde la API) y quedan vacíos cuando el cambio lo hace el sistema (planificador, datos de la demo). El detalle de cada cambio sigue en `core_auditevent`, sin contenido. Límite: `.update()` y `bulk_update` de Django no pasan por `save()` y no rellenarían `updated_by`, así que en esas tablas no se usan (lo comprueba `core/tests/test_campos_auditoria.py`).

Restricciones de integridad previstas (cada una con su prueba):

- Un solo caso abierto por titular (índice único parcial).
- Avisos únicos por (caso, tipo, secuencia): la tarea periódica es idempotente.
- Elemento de paquete: exactamente un documento o un elemento de inventario; referencia a documento con `PROTECT`.
- Concesión única por (caso, destinatario); sus elementos apuntan a una versión concreta con `PROTECT`.
- Operaciones que cambian estados o permisos se ejecutan en transacción.

## 7. Revisión y entrega de prueba

«Activo» significa que el titular no tiene ningún caso abierto. Cada transición se valida en el backend.

| Estado | Entra cuando | Sale por |
| --- | --- | --- |
| Confirmación pendiente | El sistema detecta la próxima comprobación vencida. | El titular confirma → **cancelado**. El sistema, tras un margen → Avisos. |
| Avisos | Pasa el margen sin respuesta; se emiten avisos (idempotentes). | El titular confirma → **cancelado**. El sistema, tras el intervalo y los avisos configurados → Revisión pendiente. |
| Revisión pendiente | El sistema abre el caso. | El titular confirma → **cancelado**. Un revisor autorizado lo toma → Revisión en curso. |
| Revisión en curso | El revisor toma el caso. | El titular confirma → **cancelado**. El revisor rechaza → **rechazado**. El revisor registra evidencia ficticia y aprueba → Aprobación de prueba. |
| Aprobación de prueba | Acción explícita del revisor con evidencia ficticia, rotulada como simulación. | El titular confirma antes de la entrega → **cancelado** y la aprobación queda invalidada. Tras la espera de la demo, el sistema entrega → Entrega de prueba. |
| Entrega de prueba | El sistema crea las concesiones con elementos fijados. | Estado final. |

Reglas obligatorias:

1. La inactividad solo puede generar avisos y una revisión. Nunca aprueba ni entrega.
2. Un destinatario no puede aprobar su propia solicitud con sus permisos de destinatario.
3. La aseguradora no aprueba entregas ni consulta contenido privado.
4. El revisor accede solo a los datos mínimos del caso.
5. La aprobación exige una acción explícita de un revisor autorizado y una evidencia ficticia, identificada como simulación y no como verificación real de un fallecimiento.
6. Si el titular confirma actividad antes de la entrega, el proceso pendiente se cancela y las aprobaciones de ese caso dejan de permitir entregar.
7. El destinatario autenticado recibe solo el paquete que le corresponde y solo tras la entrega autorizada de prueba.
8. Lo entregado queda fijado (T-05).
9. Revocar permisos impide accesos futuros. No se promete recuperar copias ya descargadas.
10. Se registran las acciones relevantes sin copiar contenido, mensajes ni secretos a los registros.
11. La simulación se hace en un entorno aislado y con datos ficticios; ejecutar la demo nunca habilita una entrega real.

## 8. Modalidades y aseguradora

Dos modalidades de prueba: particular y aseguradora ficticia. Los cobros y renovaciones se simulan y el estado de prueba se muestra con claridad. El representante de la aseguradora solo consulta la referencia y el estado de activación de los servicios de su propia organización; se comprueba con solicitudes directas a la API, no solo ocultando pantallas.

## 9. Cifrado y claves (resumen)

Cifrado **en el servidor**: el servicio que dispone de las claves puede descifrar para usuarios autorizados. No se anuncia como extremo a extremo, conocimiento cero ni imposibilidad técnica de acceso del operador. El acceso de las aseguradoras se impide con permisos y separación de funciones. Se cifran documentos, mensajes y notas privadas; los metadatos descriptivos (categorías, fechas, estados, tamaño) permanecen sin cifrar para poder buscar, avisar y aplicar permisos. Las claves están fuera del repositorio, de PostgreSQL y de los archivos cifrados, y separadas de la clave de Django. Perder las claves significa perder el contenido. Detalle y modelo de amenazas en `SECURITY.md`.

## 10. Exportación y conservación

Exportación del titular: JSON y archivos originales en un ZIP, con autenticación y permisos de propietario; sin claves del servidor, `.env` ni datos ajenos. Se avisa de que contiene documentos sin cifrar. Textos de conservación de la demo (propuestas de prueba, no obligaciones legales): no hay borrado automático por impago ficticio, hay aviso previo y vía de exportación, y no se promete conservación indefinida. Está redactado en `web/src/conservacion.html`. El borrado de contenido propio exige confirmación; el tratamiento de las copias de seguridad está por definir.

## 11. Evolución tras los mínimos (D01-D03)

- **D01 Ensayo privado por destinatario.** «Ver lo que recibiría» en «Mi legado»: previsualización del paquete planificado, resuelta en el backend con las mismas reglas de alcance, autorizada solo al titular. No suplanta sesiones, no crea concesiones, no envía mensajes ni cambia estados.
- **D02 Revisión de preparación explicable.** Lista de asuntos pendientes calculada con reglas deterministas sobre campos estructurados: elemento sin instrucciones o acción; paquete sin destinatario o con invitación sin aceptar; selección no disponible (si el modelo lo permite; si una restricción lo impide, se prueba el rechazo); instrucciones con revisión fuera del intervalo configurable. Sin IA, sin porcentajes de validez.
- **D03 Guía portable de continuidad.** PDF o HTML autocontenido que se abre sin servidor, con fecha, versión y alcance; el titular elige documentos; el destinatario solo genera la de su paquete entregado. Manifiesto de hashes opcional, nunca presentado como certificado.

Caso de demostración: la titular ficticia Ana, con Luis (carpeta de fotografías) y Marta (instrucciones de suscripciones), un diario sin destinatario y excluido de las entregas, una invitación pendiente, una revisión cancelada al confirmar actividad y otra aprobada solo como caso ficticio.

## 11 bis. Código de entrega («secreto») para descargar

Planteada y **aprobada (opción 2) el 23-11-2026** por la persona responsable. **Implementada** con la entrega de prueba (M14): `backend/continuity/` (`DeliveryCode`, `services.unlock`), pantalla «Paquetes recibidos» de la app y pruebas T09.

**Qué resuelve:** cuando se aprueba una entrega, el destinatario tiene que poder llegar a su paquete de forma segura, sin que baste con conocer su correo.

| Opción | Cómo funciona | Valoración |
| --- | --- | --- |
| 1. Solo la cuenta | El destinatario entra en la app con su cuenta (la vinculada al aceptar la invitación) y ve su paquete entregado. | Ya prevista. Segura, pero no comprueba nada en el momento de la entrega. |
| **2. Cuenta + código de entrega (recomendada)** | Tras la aprobación, el sistema genera un código y lo envía al correo del destinatario (en la demo, al buzón de desarrollo). El destinatario entra con su cuenta y escribe el código en «Paquetes recibidos» para desbloquearlo. | Añade una segunda comprobación: hace falta la cuenta **y** acceso al correo en ese momento. |
| 3. Enlace de descarga sin cuenta | Un enlace con un token que descarga los documentos desde el navegador. | **Desaconsejada.** Los enlaces se reenvían, quedan en historiales y registros, no exigen autenticación y contradicen D-02 (el legado solo se gestiona en la app; la web no tiene panel). |

**Reglas de la opción 2** (las mismas de CLAUDE.md, reglas 6-8):

- **Cuándo:** solo se genera tras una entrega aprobada por un revisor autorizado. La inactividad nunca lo genera.
- **Cómo es:** de un solo uso; caduca (por ejemplo, a los 30 días); se guarda solo como hash; tiene límite de intentos; y se anula si el titular confirma actividad antes de la entrega o revoca el permiso.
- **De quién:** está ligado a la concesión y a la cuenta del destinatario, igual que la invitación. Otra cuenta con el código no puede usarlo.
- **Qué desbloquea:** solo el paquete y la versión fijados en la entrega (T-05), nunca más.
- **Cifrado:** los documentos siguen cifrados en el servidor y se descifran al descargarlos. **No** es cifrado de extremo a extremo y no se anunciará como tal.
- **Correo:** en la demo no se envía ningún correo real.
- **Copias:** una vez descargado, el servicio ya no controla esa copia (SECURITY §5).

## 11 ter. Nota de un solo uso (23-11-2026, a petición de la persona responsable)

Un paquete puede llevar una **nota de un solo uso** (título y hasta 2000 caracteres). Se guarda cifrada y ni el titular puede volver a leerla: solo sustituirla o quitarla.

- **Cuándo se abre:** tras una entrega aprobada y después de que el destinatario abra su paquete con el código. Desde ese momento tiene **24 horas** (`CONTINUITY_SECRET_HOURS`).
- **Antes de abrirla:** una ventana avisa de que solo se puede ver una vez y de que conviene guardarla como .txt.
- **Al verla:** el servidor la borra en ese momento. Si caduca sin abrirse, el planificador la borra.
- **Qué no hace:** no se exporta ni aparece en las guías.

Decisión de la persona responsable: **recomendar un gestor de contraseñas como Bitwarden**, con su «acceso de emergencia», para las contraseñas. 25-11-2026: también **KeePassXC** como alternativa local y gratuita (un archivo cifrado sin servicio en línea; no tiene acceso de emergencia, así que la nota puede indicar dónde está el archivo). La nota sirve para lo que deba verse una sola vez, como explicar cómo usar ese acceso o dar una pista. La app no integra Bitwarden ni pide contraseñas.

Límite: es cifrado en el servidor. Hasta que se abre, quien opere el servidor con el llavero podría descifrarla, y las copias de seguridad hechas antes del borrado la conservan cifrada.

## 11 quater. Fase final: orientación y avisos de INCIBE (25-11-2026, decisión de la persona responsable)

Se adelantan dos piezas de `ROADMAP.md` 2.0, con sus mismas condiciones:

- **E01 Asistente «Necesito orientación».** Conversación guiada dentro de la app que pregunta una cosa cada vez y responde con contenido **preparado y revisado**, sin IA ni proveedor externo: siguiente paso, para qué sirve, documentación, dónde se tramita (enlace oficial) y fecha de comprobación de la fuente. Plazos solo si los respalda la fuente. Primer alcance: España, trámites generales tras un fallecimiento y cuentas digitales. Lista de tareas propia («pendiente», «en curso», «hecho»), que es una anotación del usuario y no prueba de nada. No pide DNI ni documentos, no da acceso a ningún legado, no activa revisiones ni entregas y deriva a un profesional lo que no sea general. Rotulado como demo y no como asesoramiento jurídico.
- **E02 Avisos de seguridad de INCIBE.** El servidor lee los canales RSS oficiales comprobados el 25-11-2026 (`https://www.incibe.es/ciudadania/avisos/feed` para ciudadanía e `https://www.incibe.es/incibe-cert/alerta-temprana/avisos/feed` para INCIBE-CERT), con lista cerrada de direcciones, tiempo y tamaño máximos y rechazo de XML con DOCTYPE. Guarda título, enlace, fecha, fuente y un resumen en texto plano, sin duplicados. La app los muestra con su autoría y enlace, el estado de la última sincronización (un fallo se muestra como tal) y «relevancia posible» cuando un aviso nombra un servicio del inventario del usuario; nunca afirma que su equipo sea vulnerable. No envía datos del usuario a INCIBE.

## 11 quinquies. Uso solo en local (28-11-2026, decisión de la persona responsable)

La app y su servidor funcionan **en el mismo ordenador**, sin un servicio en internet:

- El servidor escucha solo en `127.0.0.1` (con `serve_local`; con Docker Compose el puerto se publica solo en `127.0.0.1`). No es accesible desde otros equipos de la red ni desde internet. La app rechaza servidores de fuera del equipo que no usen `https://`.
- Los datos, los documentos cifrados y el llavero se quedan en ese equipo. Las únicas conexiones a internet las pide la persona usuaria: «Actualizar» los avisos de INCIBE y «Comprobar en filtraciones conocidas».
- Todas las cuentas (titular, personas de confianza y, en la demo, revisora) usan la app en ese mismo equipo: cada una con su correo y su contraseña.
- Consecuencias que se dicen con claridad (SECURITY §5 bis): el planificador solo avanza con el equipo encendido; el llavero está en el mismo equipo que los documentos (se recomienda el cifrado del disco); las copias de seguridad son responsabilidad de la persona usuaria.
- Un servidor accesible desde fuera (para que familiares en otras casas reciban sus paquetes) sería **otra fase**, con requisitos propios: HTTPS, correo saliente real, revisoras con MFA, copias y supervisión. No forma parte de esta versión.

## 13. Especificación de clase: API REST, sesiones y reglas de negocio (29-11-2026)

Aplicación del método de las clases de Xarxatec Activa (desarrollo guiado por especificaciones): casos de uso en `docs/casos-de-uso.md`, esquema de pantallas en `docs/esquema-pantallas.svg`, manual «Tu primer endpoint REST» y manual «Login y sesiones». Se mantiene la pila de la regla 2 (Django + DRF, no Express): cada idea del manual se traduce a su equivalente en Django. Ninguna decisión queda abierta.

### 13.1 Convenciones REST

| Manual (Express) | En Legado Digital (Django) |
| --- | --- |
| `routes/` | `urls.py` de cada app: verbo + URL, sin lógica. |
| `controllers/` | `views.py`: lee la petición, valida, decide el código y responde. |
| `repositories/` | `repositories.py`: el único sitio con consultas; **siempre filtra por propietario dentro de la consulta**. Recibe valores, devuelve objetos. |
| Lógica de negocio | `services.py` cuando hay reglas que no son solo guardar (entregas, MFA, continuidad). |
| `db.js` + `.env` | `config/settings.py` lee el entorno; `.env` está en `.gitignore`. |
| Manejador de errores global | `core/errors.py` (`custom_exception_handler`): un único formato de error y nunca detalles internos en un 500. |

- Patrón de cada endpoint: **validar → buscar → responder**. Un id que no es entero positivo no llega a la base de datos (lo rechaza la URL o el serializador: 400/404).
- Recursos en plural (`/api/v1/inventory/`, `/api/v1/people/<id>/`); prefijo de versión `/api/v1/`.
- GET nunca cambia datos. POST crea o ejecuta una acción, PATCH modifica, DELETE borra.
- Filtros por query string (`?category=correo&action=conservar`); los nombres de campo por los que se ordena salen de una lista blanca.
- SQL siempre parametrizado (el ORM de Django lo garantiza; prohibido `raw()` con texto del usuario).

**Códigos de estado y formato de error** (todas las respuestas de error son JSON con la misma forma):

```json
{ "error": "Texto para la persona", "code": "identificador_opcional", "fields": { "campo": ["mensaje"] } }
```

| Código | Cuándo | `error` (texto exacto) |
| --- | --- | --- |
| 200 / 201 / 204 | Bien / creado / sin contenido | — |
| 400 | Datos no válidos (con `fields`) | «Revisa los campos marcados.» |
| 401 | Sin sesión o sesión caducada | «Inicia sesión para continuar.» |
| 401 | Login fallido (mismo texto exista o no la cuenta) | «Correo o contraseña incorrectos.» |
| 403 | Sesión válida, pero el rol no puede | «No tienes permiso para esta acción.» |
| 404 | No existe **o es de otra cuenta** (no se confirma que exista) | «No encontrado.» |
| 409 | El estado no lo permite (ya activada, ya resuelta…) | Mensaje concreto. |
| 429 | Demasiados intentos | «Demasiados intentos seguidos. Espera un poco y vuelve a probar.» |
| 500 | Error interno | «Error interno del servidor.» (el detalle solo en el registro, sin datos sensibles) |

### 13.2 Login y sesiones (manual «Login y sesiones», sustituye a T-01)

| Decisión | Valor |
| --- | --- |
| Tipo | **Sesiones en servidor** en la tabla `accounts_session`. No JWT. |
| Token | 32 bytes de `secrets.token_urlsafe` (generador criptográfico). Opaco. |
| Almacenamiento | En la base de datos solo `id = SHA-256(token)`; nunca el token. |
| Transporte | **Cookie `session`**: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Expires` igual a la caducidad, sin `Domain`; `Secure` y prefijo `__Host-` fuera de desarrollo. El token nunca va en el cuerpo de una respuesta, ni en la URL, ni en `localStorage`. |
| App de escritorio | La cookie la recibe y la envía **el proceso principal de Electron**, que la guarda cifrada con `safeStorage`. La interfaz (renderer) no la ve nunca: es el equivalente a `HttpOnly` en un navegador. |
| Caducidad | Deslizante de **7 días**: si quedan menos de 3,5 días, se renueva. Absoluta de **30 días** desde el login. Es una app sensible (el manual propone 30 días deslizantes para apps normales). Además, la app se bloquea tras 10 minutos sin uso. |
| Login | Mismo mensaje y mismo tiempo si el correo no existe o la contraseña falla (Django calcula el hash aunque no exista la cuenta). **Rotación**: una cookie anterior se invalida y se crea una sesión nueva. |
| Logout | Primero se borra la sesión en el servidor y después la cookie (`Expires` en el pasado). |
| Cambio o recuperación de contraseña | Se cierran todas las sesiones (en el cambio, todas menos la actual). |
| Contraseñas | Argon2id (`argon2-cffi`, parámetros de Django). De 12 a 128 caracteres, sin reglas de composición; se rechazan las demasiado comunes y las parecidas al nombre o al correo. Se puede pegar. |
| Datos del usuario en respuestas | Solo `publicUser`: `{ id, email, display_name, role }`. Nunca el hash ni otros campos. |
| Denegar por defecto | Toda la API exige sesión salvo `PUBLIC_ROUTES`: health, register, login, login/mfa, login/mfa/recovery, recover, password-reset y password-reset/confirm. Añadir una ruta pública exige decidirlo aquí antes. |
| Autorización | Por objeto, con el filtro por propietario dentro de la consulta (repositorio). Un recurso ajeno da **404**. |
| Límites de intentos | Login: 20/min por IP y 5/min por correo. Segundo paso MFA: 20/min por IP, 5/min por cuenta y bloqueo creciente en base de datos. Registro, recuperación y restablecimiento: 10/h por IP. |
| CSRF | `SameSite=Lax`; las peticiones que cambian datos con una cabecera `Origin` que no esté en la lista blanca (vacía: la API solo la usa la app) se rechazan con 403; solo JSON (multipart solo en la subida de documentos); ningún GET cambia datos. |
| CORS | Sin cabeceras CORS: ningún origen web puede leer la API. |
| MFA | TOTP opcional (ver SECURITY §6 bis); el manual lo deja como ampliación. |
| Verificación del correo | Como en el manual: código aleatorio (`secrets`), solo su SHA-256 en la base de datos, caducidad de 24 horas y un solo uso; al verificar se rellena `email_verified_at`. Se pide y se confirma **con sesión** (no añade rutas públicas). Cinco fallos anulan el código. En la demo llega al buzón de desarrollo; la versión real no envía correos y lo dice. No bloquea ninguna función. |
| Pruebas | `backend/accounts/tests/test_sessions.py` cubre los tests de seguridad del manual (17). La verificación del correo está en `test_email_verification.py` (10). Si fallan, se arregla el código, no la prueba. |

### 13.3 Endpoints

Casos de uso (CU) de `docs/casos-de-uso.md`. «Pública» = sin sesión. Todas devuelven JSON salvo las descargas.

| Método | Ruta (`/api/v1/…`) | Pública | Respuesta | CU |
| --- | --- | --- | --- | --- |
| GET | `health/` | sí | 200 `{status, mode}` | — |
| POST | `auth/register/` | sí | 201 `{user, recovery_code}` + cookie | 1 |
| POST | `auth/login/` | sí | 200 `{user}` + cookie, o 200 `{mfa_required, challenge}` | 2 |
| POST | `auth/login/mfa/` | sí | 200 `{user}` + cookie | 3 |
| POST | `auth/login/mfa/recovery/` | sí | 200 `{available_at, created}` (solo demo) | 10 |
| POST | `auth/logout/` · `auth/logout-all/` | no | 204 + cookie borrada | 4, 5 |
| GET, PATCH | `auth/me/` | no | 200 `{user, expiry, sessions, email_verified_at, email_verification_available}` | — |
| POST | `auth/email/verification/` · `auth/email/verification/confirm/` | no | 202 `{detail}` · 200 `{detail, email_verified_at}`; 409 `already_verified` o `email_unavailable`; 400 `invalid_code` | 37 |
| POST | `auth/password/` | no | 200 `{detail}` | 6 |
| POST | `auth/recover/` | sí | 200 `{detail, recovery_code}` | 7 |
| POST | `auth/password-reset/` · `auth/password-reset/confirm/` | sí | 202 (siempre) · 200 | 7 (demo con correo) |
| POST | `auth/verify-password/` · `auth/recovery-code/` | no | 204 · 200 | bloqueo, — |
| GET | `auth/mfa/` | no | 200 `{enabled, enabled_at, backup_codes_left, recovery_available, recovery_request}` | 8 |
| POST | `auth/mfa/setup/` · `auth/mfa/confirm/` | no | 200 `{secret, otpauth_uri, qr}` · 200 `{backup_codes, sessions_closed}` | 8 |
| POST | `auth/mfa/disable/` · `auth/mfa/backup-codes/` | no | 204 · 200 `{backup_codes}` | 9 |
| POST | `auth/mfa/recovery/cancel/` | no | 204 | 10 |
| GET | `auth/mfa/recovery/requests/` | no (revisora) | 200 `[...]` | 11 |
| POST | `auth/mfa/recovery/requests/<id>/approve/` · `…/reject/` | no (revisora) | 200 `{state}` | 11 |
| GET, POST | `inventory/` | no | 200 `[...]` · 201 | 13, 14 |
| GET, PATCH, DELETE | `inventory/<id>/` | no | 200 · 200 · 204 | 15 |
| GET, POST | `people/` | no | 200 · 201 | 19 |
| GET, PATCH, DELETE | `people/<id>/` | no | 200 · 200 · 204 | 22 |
| POST | `people/<id>/invite/` · `people/<id>/revoke/` | no | 200 `{invitation_code}` · 200 | 20, 22 |
| GET | `people/<id>/preview/` | no | 200 (ensayo) | 17 |
| POST | `invitations/lookup/` · `invitations/accept/` · `invitations/decline/` | no | 200 | 21 |
| GET | `invitations/trusted-by/` | no | 200 | 21 |
| GET, POST | `documents/` | no | 200 · 201 (multipart) | 23 |
| GET, PATCH, DELETE | `documents/<id>/` | no | 200 · 200 · 204 | 24 |
| GET | `documents/<id>/download/` | no | 200 binario | 24 |
| GET, POST | `packages/` | no | 200 · 201 | 16 |
| GET, PATCH, DELETE | `packages/<id>/` | no | 200 · 200 · 204 | 16 |
| GET | `readiness/` · `guide/` | no | 200 | 18, D03 |
| GET, PATCH | `continuity/` | no | 200 | 25, 30 |
| POST | `continuity/confirm/` | no | 200 | 25 |
| GET | `review/cases/` | no (revisora) | 200 | 27 |
| POST | `review/cases/<id>/take/` · `…/approve/` · `…/reject/` | no (revisora) | 200 | 27 |
| GET | `received/` · `received/<id>/` | no | 200 | 29 |
| POST | `received/<id>/unlock/` · `received/<id>/secret/reveal/` | no | 200 | 29 |
| GET | `received/<id>/documents/<doc>/download/` · `received/<id>/guide/` | no | 200 | 29, D03 |
| GET | `activity/events/` | no | 200 (100 últimos) | 30 |
| GET | `service/` | no | 200 | 31 |
| POST | `service/simulate-payment/` · `service/activate-policy/` | no | 200 | 31 |
| GET, POST | `insurer/policies/` | no (aseguradora) | 200 · 201 | 32 |
| GET | `export/` | no | 200 ZIP | 33 |
| GET | `guidance/` · `guidance/tasks/` | no | 200 | 34 |
| POST, PATCH, DELETE | `guidance/tasks/` · `guidance/tasks/<id>/` | no | 201 · 200 · 204 | 34 |
| GET | `alerts/` | no | 200 | 35 |
| POST | `alerts/sync/` | no | 200 | 35 |

### 13.4 Reglas de negocio (fuente de verdad para validaciones)

**Cuenta y acceso**
- Contraseña: de 12 a 128 caracteres; sin reglas de composición.
- Registro con un correo existente: «Ya hay una cuenta con este correo. Prueba a iniciar sesión.» (decisión consciente: es una app local con pocas cuentas).
- Sesión: 7 días deslizantes y 30 días como máximo; máximo 10 sesiones por cuenta (la más antigua se cierra).
- Bloqueo de la app: 10 minutos sin uso, al bloquear Windows o tras 5 contraseñas incorrectas en el desbloqueo.
- MFA: código TOTP de 6 cifras, ±30 s, sin repetir; 10 códigos de respaldo; 5 fallos seguidos → bloqueo de 15 min que se duplica en cada bloqueo (máximo 24 h).
- Recuperación asistida (demo): espera de 7 días (mínimo 1), una solicitud por cuenta cada 24 h.

**Legado**
- Cada elemento del inventario tiene una sola acción prevista: conservar, solicitar cierre, mantener sin compartir o sin decidir.
- Revisión recomendada de las instrucciones: cada 180 días.
- Documentos: PDF, TXT, JPG o PNG; el contenido debe coincidir con la extensión; 20 MB como máximo (`DOCUMENT_MAX_MB`).
- Un paquete solo puede ir a una persona marcada con «Puede recibir paquetes»; un documento en una entrega activa no se puede borrar.

**Continuidad y entrega**
- Comprobación periódica: cada 30 días (configurable por la persona).
- Sin confirmación: recordatorio; a los 7 días, aviso 1; a los 7 días, aviso 2; a los 7 días, caso de revisión. La inactividad **nunca** entrega nada.
- Una revisora aprueba con evidencia ficticia de al menos 10 caracteres; nadie revisa un caso del que es titular o destinataria.
- Entrega de prueba: 2 días después de la aprobación, salvo que la persona confirme antes.
- Nota de un solo uso: se abre una vez y se borra a las 24 h.

**Conservación**
- Historial visible: los 100 movimientos más recientes; la exportación lleva el historial completo.

## 12. Fuera de alcance

Red social, memoriales públicos, avatares, blockchain, asesoramiento jurídico automatizado, panel web de gestión, pagos reales, correo real, dominios, hosting y firma de binarios. Un chatbot con IA, la protección de cuentas y la monitorización son planificación futura: ver `ROADMAP.md`. No se anunciarán como disponibles.
