# Seguridad: modelo de amenazas y límites conocidos

Actualizado: 22 de noviembre de 2026.

**Estado: parte de los controles de este documento siguen previstos.** La columna «Estado» indica cuáles existen. Ya existen: la web estática, comprobada por `web/tests`; la base del backend (denegación por defecto, errores sin detalles, cabeceras, Argon2, `check --deploy` contra `DEMO_MODE`); el aislamiento de la ventana de Electron; y, desde el 22-11-2026, **cuentas, tokens revocables, límites de intentos, recuperación por el buzón de desarrollo, inventario aislado por titular, personas de confianza con invitación validada, documentos cifrados con AES-256-GCM y registro de actividad sin contenido**. Aún no hay entrega de paquetes.

Este documento no es una certificación de seguridad ni una auditoría. No se promete seguridad máxima, ausencia de incidentes ni cumplimiento normativo certificado.

## 1. Qué se protege

1. Documentos, mensajes y notas privadas del titular.
2. El inventario y las instrucciones.
3. Qué se entrega, a quién y cuándo (concesiones y estados).
4. Credenciales de acceso a la app y claves de cifrado del servidor.
5. La integridad del proceso: nadie debe poder provocar una entrega sin la aprobación de un revisor autorizado.

## 2. Actores

| Actor | Confianza | Notas |
| --- | --- | --- |
| Titular | Alta sobre sus datos. | Solo ve lo suyo. |
| Destinatario, persona invitada | Limitada. | Sin acceso hasta una entrega autorizada y solo a su paquete. |
| Revisor | Limitada. | Datos mínimos del caso. |
| Representante de aseguradora | Baja sobre contenido. | Solo referencia y estado de su organización. |
| Operador del servicio | Alta técnica. | Dispone de las claves: puede descifrar. Ver sección 5. |
| Atacante externo, usuario malintencionado | Ninguna. | |

## 3. Amenazas y controles previstos

| Amenaza | Control previsto | Prueba prevista | Estado |
| --- | --- | --- | --- |
| Acceder a datos de otro cambiando un identificador (IDOR). | Autorización por objeto en cada operación, denegación por defecto. | T05, T10 con solicitudes directas a la API. | en curso: verificado para inventario y actividad (`inventory/tests`, 404 con IDs ajenos; revisor y aseguradora 403). Faltan documentos, paquetes y exportación. |
| Aseguradora que consulta contenido. | Permisos del backend y separación de funciones, no solo ocultar pantallas. | T10. | previsto |
| Entrega por inactividad o por simple suplantación. | Máquina de estados validada en el servidor; la entrega exige aprobación explícita de un revisor distinto del titular y del destinatario. | T07, T08, T09. | verificado (23-11-2026): la inactividad llega como mucho a «revisión pendiente»; una restricción de la base de datos impide aprobar o entregar sin revisora ni evidencia; el destinatario necesita su cuenta y un código de entrega de un solo uso (`continuity/tests`, `test:e2e:entrega`). |
| Destinatario que se aprueba a sí mismo. | Regla de separación de funciones. | T08. | verificado (23-11-2026): solo cuentas con rol de revisión aprueban (titulares y destinatarios reciben 403) y una revisora vinculada al titular no puede revisar su caso. |
| Correo ajeno que se «reclama». | Vínculo mediante una invitación validada; escribir el correo no da acceso. | T06. | verificado (22-11-2026): aceptar exige el código (solo se guarda su hash; un solo uso; caduca a los 14 días; muere al reenviar o revocar; límite de 20 intentos por hora) **y** una cuenta de titular con el mismo correo; el titular no puede aceptarse; aceptar no da acceso a ningún dato del legado (`people/tests`). |
| Archivo malicioso (ejecutable, HTML o script, ruta manipulada). | Lista de tipos (PDF, TXT, JPG, PNG), comprobación de extensión, tipo y nombre en el servidor, límite de 20 MB, almacenamiento fuera de rutas públicas, descarga solo tras comprobar permisos, sin renderizar HTML. | T12. | verificado (22-11-2026): tipo por los primeros bytes y no por lo que diga el cliente; la subida se corta al pasar el límite; nombre saneado y guardado con nombre aleatorio; descarga solo como adjunto con `nosniff` y CSP `sandbox`; la app nunca muestra el documento dentro de su ventana. |
| Robo de la base de datos o del volumen de archivos. | Contenido cifrado con claves que no están en la base de datos, el volumen ni el repositorio. | T03, T04. | verificado (22-11-2026): PostgreSQL solo guarda metadatos; los archivos son `LDE1` cifrados; el llavero es otra carpeta, que no puede estar dentro de la de documentos. Quien robe la base de datos y los archivos sin el llavero no puede leer el contenido. |
| Manipulación o sustitución de un archivo cifrado. | AES-GCM autenticado con datos asociados (tipo, id, propietario); fallo seguro sin contenido parcial. | T04. | verificado (22-11-2026): un byte cambiado, un archivo de otro documento o un archivo recortado dan error sin contenido. |
| Duplicados o efectos repetidos por el planificador. | Restricciones únicas, bloqueo de filas, tarea idempotente. | T07. | verificado (23-11-2026): un caso abierto por titular, avisos únicos por (caso, tipo, secuencia), bloqueo de filas y entrega solo desde «aprobación de prueba». |
| Manipular el tiempo en producción. | `DEMO_MODE` solo en demostración; `check --deploy` falla si está activo en publicación. | Prueba del perfil de publicación. | verificado: `core/tests/test_security.py` y `check --deploy` con `DJANGO_ENV=production DEMO_MODE=true` → `legado.E001`, salida 1. El reloj (T-04) existe desde el 23-11-2026 y sin `DEMO_MODE` no se mueve ni aplica desplazamiento (`continuity/tests`). |
| Fuerza bruta contra el acceso. | Limitación de intentos y contraseñas con hash de Django. | T01. | verificado (22-11-2026): Argon2, validadores de Django (mínimo 12 caracteres, no habituales, no parecidas al correo), límite por IP (20/min) y por cuenta (5/min) con respuesta 429, mismo mensaje exista o no la cuenta. Límite: el contador está en la memoria del proceso. |
| Robo o reutilización de un token. | Tokens opacos guardados como hash; caducidad deslizante de 2 h y máxima de 7 días; revocación al cerrar sesión o al cambiar la contraseña; en la app, solo en el proceso principal y cifrado con el almacén del sistema, ligado a la dirección del servidor. | T01, `test:e2e`. | verificado (22-11-2026). |
| Recuperación de contraseña abusada. | Código de Django de un solo uso que caduca en 1 h y deja de valer al cambiar la contraseña o iniciar sesión; misma respuesta exista o no la cuenta; cierra todas las sesiones; en la demo el mensaje no sale del servidor. | T01. | verificado (22-11-2026). |
| Contraseñas ajenas guardadas por error en el inventario. | El servidor rechaza textos con forma de contraseña (`contraseña:`, `clave =`…) y la interfaz explica que solo se indique dónde están. Es una ayuda, no una garantía. | `pytest inventory`, `test:e2e`. | verificado como ayuda (22-11-2026). |
| XSS en la interfaz. | React escapa por defecto; CSP restrictiva; nada de `dangerouslySetInnerHTML` con datos de usuario. | T13. | en curso: la app usa React con CSP `default-src 'none'`, `script-src 'self'`, `connect-src 'none'` y sin `dangerouslySetInnerHTML`. Aún no muestra datos de usuario. |
| Fuga de secretos a registros o respuestas. | Registros de auditoría sin contenido; errores sin secretos. | Revisión y prueba de registros. | previsto |
| Robo de sesión desde el renderer de Electron. | Tokens fuera del renderer; ver sección 6. | T14. | verificado (22-11-2026): `test:e2e` comprueba que el token no aparece en la página ni en el almacenamiento del navegador y que el archivo de sesión no lo contiene en claro; el puente solo ofrece operaciones concretas con datos validados en el proceso principal. |

## 4. Cifrado de contenido (documentos: implementado el 22-11-2026)

Implementado para los documentos en `backend/documents/crypto.py` y, desde el 23-11-2026, para los **mensajes de los paquetes**, cuya versión va en los datos asociados para que no se pueda volver a colocar un mensaje antiguo. Las instrucciones del inventario siguen sin cifrar porque se usan en la búsqueda. Metadatos que quedan sin cifrar en un documento: título, descripción, nombre original, tipo, tamaño, fechas e identificador de clave. Son necesarios para listar y aplicar permisos; conviene no poner información sensible en el título.

- Algoritmo: AES-256-GCM con la biblioteca `cryptography`.
- Clave por objeto derivada con HKDF-SHA256 a partir de una clave maestra identificada, con sal aleatoria por objeto. Nonce aleatorio de 96 bits.
- Formato versionado: cabecera con identificador de formato, versión, identificador de clave, sal y nonce, seguida del texto cifrado y la etiqueta de autenticación.
- Datos asociados autenticados: tipo de objeto, identificador y propietario.
- Se cifran: documentos, mensajes y notas privadas.
- Siguen sin cifrar (necesarios para buscar, avisar y aplicar permisos): categorías, nombres visibles del elemento si se usan para buscar, fechas, estados, tipo y tamaño. La lista definitiva se documentará al implementar.

### Claves

- Viven en un llavero de archivos fuera del repositorio, de PostgreSQL y de los archivos cifrados, separado de la `SECRET_KEY` de Django.
- En desarrollo se generan una vez (comando explícito e idempotente) y se conservan en un volumen propio; no se regeneran al arrancar.
- Soportan rotación mediante el identificador de clave: las nuevas escrituras usan la clave vigente y las anteriores siguen siendo legibles.
- **Perder las claves implica perder el contenido cifrado.** La copia de seguridad de las claves se guarda aparte de las copias de datos.
- **Procedimiento (demo):** las claves se crean con `python manage.py create_keys` en `LEGADO_KEYRING_DIR` (por defecto `backend/var/llavero/`, fuera del repositorio) y se rotan con `create_keys --rotate`. Copia de seguridad: guardar esa carpeta en un medio distinto de la base de datos y de `LEGADO_DOCUMENTS_DIR`. En publicación, ambas carpetas deben ir fuera del proyecto y en volúmenes separados.

## 4 bis. Nota de un solo uso

Cifrada como los mensajes, con su propia versión en los datos asociados. El titular no puede volver a leerla. Se copia cifrada a la concesión al entregar. El destinatario solo puede verla tras abrir su paquete con el código, una vez y durante 24 horas; al verla o al caducar se borra el contenido (`blob` vacío). Probado en `continuity/tests` (`TestOneTimeSecret`) y en `test:e2e:entrega`. Límites: hasta que se abre, el operador con el llavero podría descifrarla, y las copias de seguridad anteriores al borrado la conservan cifrada.

## 5 bis. Uso solo en local (decisión del 28-11-2026; ver SPEC §11 quinquies)

- **Superficie de red mínima:** el servidor solo escucha en `127.0.0.1`. Nada llega desde otros equipos; las únicas salidas a internet las inicia la persona usuaria (avisos de INCIBE y comprobación de contraseñas por k-anonimato).
- **El llavero está en el mismo equipo** que la base de datos y los documentos. El cifrado protege frente a quien copie solo la base de datos o los archivos, pero no frente a quien tenga el equipo entero con acceso de administrador. Recomendado: cifrado de disco (BitLocker en Windows, cifrado completo al instalar Lubuntu), contraseña de la sesión del sistema y una copia del llavero fuera del equipo (por ejemplo, un USB guardado aparte).
- **El proceso de continuidad solo avanza con el equipo encendido:** comprobaciones, avisos y revisión los ejecuta el servidor local. Con el equipo apagado no ocurre nada; nunca se entrega nada por error, pero tampoco avanza.
- **Las personas de confianza usan el mismo equipo** para aceptar invitaciones y recibir paquetes.
- **Copias:** si se pierde el disco sin copia, se pierde todo. `backup_create` («Hacer copia de seguridad.cmd») y el llavero guardado aparte son la protección.

## 5. Límites conocidos del modelo

- Es **cifrado en el servidor**, no de extremo a extremo. El servicio que tiene las claves puede descifrar. Quien opere el servidor y tenga acceso a las claves podría leer el contenido: se mitiga con separación de funciones, registros y control de acceso, no con imposibilidad técnica.
- La entrega a un destinatario descifra en el servidor y envía el contenido por la conexión HTTPS. Una vez descargado, el contenido ya no está bajo control del servicio.
- La exportación del titular contiene documentos sin cifrar y se avisa de ello.
- El tratamiento de las copias de seguridad tras un borrado está por definir.
- Metadatos sin cifrar (sección 4).
- No se ha hecho ninguna auditoría ni prueba de intrusión.
- Los instaladores de la demo no estarán firmados.
- Si se propusiera otro modelo (por ejemplo, claves por usuario), habría que justificar antes cómo se recuperan las claves y cómo accede un destinatario.
- **Docker Compose (`compose.yaml`) es solo para desarrollo y demo:** usa el servidor de desarrollo de Django y una contraseña fija de PostgreSQL. Lo que sí hace: PostgreSQL no publica ningún puerto, la API solo escucha en `127.0.0.1`, el servicio corre con un usuario sin privilegios que no puede modificar el código, y el llavero está en un volumen distinto de la base de datos y de los documentos. Quien controle Docker en ese equipo puede leer todos los volúmenes, llavero incluido. `docker compose down -v` borra el llavero y, con él, la posibilidad de descifrar los documentos.

## 6. Autenticación y aplicación de escritorio

- **Sesiones (29-11-2026, manual «Login y sesiones», SPEC §13.2; sustituye al token de knox del 22-11-2026):** sesiones en servidor en `accounts_session` con token de `secrets.token_urlsafe(32)` del que solo se guarda el SHA-256; viaja únicamente en la cookie `session` (HttpOnly, SameSite=Lax, Path=/, Expires; `Secure` y prefijo `__Host-` fuera de desarrollo), nunca en cuerpos ni URLs. Caducidad deslizante de 7 días y absoluta de 30, máximo 10 por cuenta, rotación al entrar, cierre primero en el servidor, comprobación de `Origin` en las peticiones que cambian datos. Probado en `accounts/tests/test_sessions.py` (17).
- **Verificación del correo (29-11-2026):** código de `secrets` (unos 50 bits), solo su SHA-256 en la base de datos, comparación en tiempo constante, 24 horas, un solo uso y anulado tras cinco fallos. Se pide y se confirma con sesión. El código solo viaja en el correo (en la demo, el buzón de desarrollo, que no sale del equipo); la versión real no envía correos y no ofrece la verificación. Probado en `accounts/tests/test_email_verification.py` (10).
- *Histórico:* **Implementado (22-11-2026):** un token opaco de `django-rest-knox` por sesión, guardado como hash, con caducidad deslizante de 2 h, máxima estricta de 7 días y revocación al cerrar sesión o restablecer la contraseña. Sin JWT ni protocolo propio. Ver SPEC T-01.
- **Implementado:** el token vive en el proceso principal de Electron, cifrado con `safeStorage` y ligado a la dirección del servidor (no se envía a otro). En Linux, si el almacén es `basic_text` (sin llavero), no se guarda en disco: se avisa en la pantalla y la sesión dura lo que la app abierta. Un archivo de sesión dañado se descarta.
- El registro de actividad guarda acción, cuenta, tipo e id del objeto y fecha; nunca textos, contraseñas ni tokens (probado en `accounts/tests`).
- Electron (**implementado y comprobado por T14**, ver `desktop/README.md`): integración de Node desactivada en el renderer, aislamiento de contexto y `sandbox` activados, `webSecurity` mantenida, CSP restrictiva servida desde un protocolo propio `app://legado` (no `file://`), navegación, redirecciones y ventanas externas bloqueadas, origen de los mensajes IPC validado, interfaz de preload estrecha y congelada, permisos del navegador denegados. El renderer no tiene acceso a la red (`connect-src 'none'`): solo el proceso principal habla con el backend, sin redirecciones ni cookies. La URL del backend se valida (`http://` solo en el propio equipo). Fusibles de Electron en el paquete: sin `RunAsNode`, `NODE_OPTIONS` ni `--inspect`, e integridad del ASAR activada. No se aceptan URLs arbitrarias para acciones privilegiadas.
- Límite conocido de las pruebas: en contenedores que se ejecutan como root, Chromium solo arranca con `--no-sandbox` (sin sandbox del sistema operativo). En el uso normal no se pasa esa opción.
- HTTPS fuera del desarrollo local. Los datos, claves y archivos de la demo no se mezclan con un entorno real.
- Contraseñas con hash de Django (Argon2 si se puede instalar; si no, el predeterminado). Nunca en texto plano ni en registros.

- **Cambio de contraseña desde la app (25-11-2026):** exige la contraseña actual, aplica los mismos validadores que el registro, mantiene la sesión desde la que se cambia y revoca las demás; los intentos con la actual equivocada quedan en «Actividad» y tienen límite por hora. «Cerrar sesión en todos los equipos» revoca todos los tokens en el servidor.

- **Conexión saliente a INCIBE (25-11-2026):** es la única petición del servidor a internet. Solo a dos direcciones fijas de www.incibe.es por HTTPS (también tras redirecciones), con 15 s y 3 MB máximos; el XML con DOCTYPE o entidades se rechaza y el contenido se guarda como texto plano. No se envía ningún dato del usuario. La «relevancia posible» se calcula en el servidor con el inventario propio y es una coincidencia de nombres, no un diagnóstico.
- **Asistente de orientación:** contenido fijo y revisado, sin IA ni proveedor externo; no lee el legado ni cambia permisos.

- **Versión real sin correo (25-11-2026):** el código de recuperación (unos 98 bits aleatorios) se muestra una sola vez, se guarda solo su hash SHA-256, se compara en tiempo constante, se anula al usarlo y tiene límite de intentos por IP y por correo; quien lo tenga junto con el correo puede cambiar la contraseña, así que debe guardarse como una contraseña. El código de invitación se muestra a quien invita; solo lo acepta una cuenta con el correo invitado y aceptar no da acceso al legado. La base de datos, los documentos y el llavero de la versión real están separados de los de la demo.

- **Copias de seguridad (26-11-2026):** la copia completa incluye el llavero salvo con `--sin-llavero`; quien tenga la carpeta puede leer los documentos, así que se guarda como una contraseña. La copia no está cifrada como conjunto (sus documentos sí): cifrarla con una contraseña aparte queda para otra iteración. Si se pierde el llavero y no hay copia, los documentos no se pueden recuperar.
- **Contraseña perdida:** el cifrado no depende de la contraseña de la cuenta, así que olvidarla no hace perder datos: se recupera con el código o, sin él, quien administra la instalación usa `manage.py changepassword`.

- **Bloqueo de la app (26-11-2026):** tras 10 minutos sin uso, al bloquear Windows o a petición. Mientras dura, el área de trabajo no se monta (no queda información en la página). El desbloqueo comprueba la contraseña en el servidor sin crear sesiones; 5 fallos cierran la sesión. Lo que no se hubiera guardado en un formulario abierto se descarta. Es una protección frente a quien se acerque al equipo, no frente a quien controle la sesión de Windows o el servidor.
- **Búsqueda:** el texto que se busca en el inventario no se envía al servidor (no aparece en sus registros); se filtra en el proceso principal de la app.

- **Arranque automático del servidor (26-11-2026):** la app solo ejecuta un script fijo (`servidor-en-segundo-plano.cmd`) de la carpeta del proyecto en Documentos, y solo si no responde ningún servidor; lo para al cerrarse y no toca servidores que no arrancó. El servidor escucha solo en `127.0.0.1`. Quien pueda escribir en esa carpeta ya tiene la cuenta de Windows del usuario.

## 6 bis. Verificación en dos pasos (implementada el 28-11-2026, opcional)

- **Método:** TOTP estándar (RFC 6238) con una app de autenticación; sin criptografía propia (pyotp y segno, versiones fijadas con hash).
- **Secreto:** cifrado con AES-256-GCM y el llavero aparte, con datos asociados distintos para el secreto pendiente y el activo. El QR se dibuja en la app a partir de una matriz: no se carga ninguna imagen ni servicio externo.
- **Acceso:** con la contraseña correcta, el servidor no entrega el token; devuelve un reto firmado que caduca a los 5 minutos, deja de valer al primer uso correcto o si cambian la contraseña o la MFA, y no contiene nada derivado de la contraseña. El reto se queda en el proceso principal de la app (la interfaz no lo ve).
- **Contra la fuerza bruta:** límites por minuto (IP y cuenta) y un bloqueo temporal creciente guardado en la base de datos (5 fallos seguidos → 15 minutos, después 30, 60… hasta 24 horas), que no se pierde al reiniciar el servidor. Cada fallo y cada bloqueo quedan en «Actividad».
- **Repeticiones:** un código aceptado no vuelve a valer (se guarda el último intervalo); se admite ±1 intervalo por diferencias de reloj; las comprobaciones bloquean la fila de la cuenta.
- **Códigos de respaldo:** 10, de un solo uso, con unos 50 bits aleatorios; se guardan como HMAC-SHA256 con una clave del servidor (si se cambia `DJANGO_SECRET_KEY`, dejan de valer y hay que generar otros).
- **Gestión:** activar exige la contraseña y un primer código, y cierra las demás sesiones; renovar los códigos de respaldo y desactivar exigen la contraseña y un código.
- **Recuperación:** recuperar la cuenta con el código de recuperación o el restablecimiento cambia la contraseña y cierra las sesiones, pero no desactiva la MFA.
- **Recuperación asistida (solo en la demo):** si se pierden el móvil y los códigos de respaldo, se pide tras la contraseña; hay una espera obligatoria con aviso al correo, se anula si la persona titular entra con su segundo factor, la cancela o cambia su contraseña o su MFA (huella HMAC guardada con la solicitud), hay una solicitud por cuenta y día, y la decide una persona revisora (nadie la suya). En la versión real no se ofrece: sin correo saliente ni revisoras le faltarían sus dos protecciones; una versión real necesitaría revisoras con su propia MFA (el código ya lo exige fuera de la demo) y avisos por correo real.
- **Límites:** protege el acceso a la cuenta; no protege frente a un equipo ya comprometido ni sustituye al bloqueo de la app. En producción, los límites por minuto necesitan una caché compartida (el bloqueo en base de datos no).

## 6 ter. Comprobación de contraseñas expuestas (implementada el 28-11-2026, opcional)

Autorizada por la persona responsable el 28-11-2026 (CLAUDE.md, regla 13). Está en la app de escritorio: en «Mi cuenta» («Revisar una contraseña») y como botón opcional en el registro y al cambiar la contraseña. **Nunca se ejecuta sola** ni al escribir: solo al pulsar un botón.

- **Dónde se calcula:** todo en el proceso principal de Electron (`desktop/src/main/passwordCheck.ts`). La interfaz no calcula hashes y no tiene red (CSP `connect-src 'none'`); solo pide la operación por el puente (`checkPasswordLocal`, `checkPasswordBreaches`).
- **1. Lista local, sin conexión** («Revisar en este equipo», y siempre antes de la consulta externa): lista **propia** de palabras y patrones obvios (`commonPasswords.ts`, misma licencia que el proyecto), con reglas para sus variantes: mayúsculas, números o símbolos al final, sustituciones como «4» por «a», secuencias, filas del teclado, repeticiones y menos de 6 caracteres. No se ha incluido una lista pública porque las más conocidas proceden de filtraciones reales y su origen o su licencia plantean dudas.
- **2. Pwned Passwords por rango** («Comprobar en filtraciones conocidas»): SHA-1 en el equipo; se envía `GET https://api.pwnedpasswords.com/range/<5 primeros caracteres en mayúsculas>` por HTTPS, sin redirecciones, con `Add-Padding: true` y un User-Agent genérico sin datos de la persona ni del equipo. El sufijo (35 caracteres) se compara en el equipo; las líneas de relleno (recuento 0) se ignoran. Tiempo de espera de 6 s y 512 KB como máximo; una respuesta con formato extraño no se interpreta.
- **Qué no sale nunca:** ni la contraseña ni el hash completo, a nadie (tampoco al servidor de Legado, que no interviene). No se guardan ni se escriben en registros; el resultado devuelto a la interfaz solo lleva el tipo, el recuento, la fecha y la fuente.
- **Resultados honestos, con fecha y fuente:** «Aparece en filtraciones conocidas (N veces)» (recomienda cambiarla en el servicio donde se use; la app no cambia ninguna contraseña), «Sin coincidencias en la fuente consultada» (con la aclaración de que no garantiza que sea segura), «Es una contraseña muy común» (lista local) y «No se ha podido comprobar» (sin conexión, tiempo agotado o respuesta no válida; también se indica que no se ha enviado la contraseña).
- **Fuente:** Pwned Passwords, de Have I Been Pwned, con atribución visible en cada resultado.
- **Pruebas:** `desktop/tests/unit/passwordCheck.test.ts` simula la petición (prefijo de 5 caracteres en mayúsculas, nada más en la URL ni en las cabeceras, relleno ignorado, recuento, error de red y tiempo agotado). La prueba de ventana usa respuestas de rango construidas a mano para contraseñas inventadas (`LEGADO_PWNED_FIXTURE_DIR`, solo en desarrollo: la app instalada lo ignora) y comprueba qué se habría enviado. No hay contraseñas reales en las pruebas.
- **Límites:** k-anonimato reduce lo que se revela, pero el servicio ve la dirección IP y un prefijo de 5 caracteres del hash. «Sin coincidencias» solo dice que no está en esa fuente hoy.

## 7. Qué no se afirma

No se afirma cifrado de extremo a extremo, conocimiento cero, imposibilidad de acceso del operador, validez jurídica de las instrucciones ni cumplimiento certificado. Los controles de esta página son un plan hasta que su fila de `CHECKLIST.md` esté `verificado`.
