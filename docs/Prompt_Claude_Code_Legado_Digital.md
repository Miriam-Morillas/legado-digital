# Legado Digital: prompt para Claude Code e instrucciones sencillas

Preparado a partir de «proyecto app.pdf» y de las decisiones concretadas en la conversación.

Actualizado el 21 de noviembre de 2026 tras comparar las páginas públicas de Occident y Mi Legado Digital. La evolución propuesta añade un ensayo privado del legado, una revisión de preparación y una guía portable. Son ventajas que se pretende construir y validar, no una superioridad ya acreditada frente a esos servicios. La comparación completa está en `Comparativa_y_Propuesta_Legado_Digital.md`; este prompt puede utilizarse por separado.

Se ha añadido también una planificación para versiones 2.0 y 3.0: asistente de trámites, protección de la cuenta, avisos de INCIBE y monitorización con agentes limitados. Se desarrolla en `Hoja_Ruta_V2_V3_y_Nombres.md` y se resume en la sección 17. Es planificación futura; no debe implementarse junto con la primera versión. La marca sigue pendiente de elección y comprobación.

## Cómo utilizar este archivo

1. Crea una carpeta para el proyecto y ábrela con Claude Code.
2. Guarda este archivo y, si puedes, el PDF original dentro de esa carpeta.
3. Pega el texto del apartado «Prompt completo», o pídele: «Lee Prompt_Claude_Code_Legado_Digital.md y ejecuta su apartado Prompt completo. Usa Instrucciones sencillas como reglas de trabajo».
4. Permite que instale las dependencias necesarias del proyecto y que ejecute sus comprobaciones. Los permisos concretos dependen de tu configuración de Claude Code; este documento no los cambia.
5. Si tienes que continuar en otra sesión, usa el mensaje de continuación incluido al final.

No necesitas encargar a Claude todas las mejoras a la vez: el prompt establece una primera versión comprobable y una segunda pasada de mejoras.

## Decisiones ya tomadas

| Aspecto | Decisión |
| --- | --- |
| Nombre | Legado Digital, provisional; marca definitiva pendiente de elegir y comprobar. |
| Requisitos de origen | Los del PDF de una página; no hay otra rúbrica adicional. |
| Web | Presentación del servicio y descarga de la aplicación. La web pública no tendrá un panel para gestionar el legado. |
| Aplicación | De escritorio, con ventana propia, para Windows y Linux. |
| Primera versión | De prueba, con datos ficticios y funcionamiento verificable. |
| Interfaz | Tonos cálidos combinados con azul eléctrico, con un aspecto tranquilo, claro y profesional. |
| Identidad visual | Logo original que combine derecho y seguridad. |
| Tecnologías del PDF | React y TypeScript, Django y PostgreSQL. |
| Prioridad | Completar y comprobar los mínimos; después mejorar. |

**Aclaración de arquitectura:** gestionar los datos solo desde la app se refiere a la interfaz del producto. Se propone un backend común para las cuentas, los documentos y las comprobaciones periódicas. En desarrollo podrá ejecutarse localmente. Una instalación usada desde otro ordenador necesitará un backend accesible y configurado. La web de presentación no sustituye ese backend.

---

## Prompt completo

**INICIO DEL PROMPT PARA CLAUDE CODE**

Actúa como desarrollador de producto con experiencia en aplicaciones de escritorio, frontend, Django, bases de datos y seguridad. Quiero que construyas un proyecto ejecutable con nombre provisional **Legado Digital**. Centraliza la marca visible en una configuración sencilla para poder cambiarla cuando se elija un nombre. No presupongas que el nombre o un dominio están disponibles. Trabaja sobre archivos reales, instala las dependencias del proyecto cuando sea necesario, ejecuta el código y comprueba los resultados disponibles en tu entorno.

Comunícate conmigo en español claro. Mi prioridad es obtener una primera versión de prueba que cumpla los requisitos descritos y que yo pueda ejecutar y presentar. Después debes dedicar una pasada a mejorar la calidad.

### 1. Qué producto debes construir

Legado Digital permite organizar la información de la vida digital de una persona y preparar instrucciones y contenidos para personas de confianza. Debe permitir:

- Crear un inventario de cuentas, servicios y otros elementos digitales.
- Añadir personas de confianza y destinatarios.
- Guardar documentos y mensajes y preparar paquetes específicos para cada destinatario.
- Registrar comprobaciones periódicas de actividad y gestionar avisos y revisiones.
- Demostrar una entrega controlada de contenido ficticio, con permisos comprobados.
- Exportar la información del titular.
- Explicar cómo se conservaría la información si el usuario dejara de pagar o el servicio cerrara.

Hay dos vías de acceso al servicio: contratación directa por particulares y prestación incluida por una aseguradora en una póliza. En esta primera versión ambas se representan en modo de prueba, sin cobros.

La aseguradora no puede consultar el inventario, los documentos, los mensajes ni los paquetes privados. La inactividad, por sí sola, nunca autoriza una entrega. Las instrucciones orientan a los familiares: el producto no sustituye un testamento ni transfiere bienes o cuentas automáticamente.

La propuesta propia debe centrarse en **preparar, comprobar y mantener un plan de continuidad digital comprensible para cada destinatario**. Se ha revisado la oferta pública de Occident y Mi Legado Digital: la idea general, los destinatarios y el modelo con aseguradoras ya existen. No presentes esos elementos como invenciones del proyecto. Tampoco asumas que una función no existe en otra plataforma porque no se explique públicamente.

La identidad y los flujos deben ser originales. No copies textos comerciales, eslóganes, logotipos, imágenes, código ni composiciones de esas páginas. No añadas afirmaciones de superioridad, precios comparativos o prestaciones jurídicas que no hayamos demostrado. Los nombres de los competidores solo deben aparecer, si hace falta, en documentación de análisis, no como contenido promocional de la demo.

Si encuentras el PDF original, léelo antes de implementar. Las decisiones explícitas de este prompt concretan y actualizan su descripción inicial. No existe una rúbrica adicional que debas adivinar.

### 2. Alcance confirmado de la primera versión

Construye estas tres piezas conectadas:

1. **Web pública de presentación y descarga.** Explica el producto y ofrece los instaladores disponibles. No incluye un panel web de gestión del legado, registro de usuarios del servicio ni acceso a sus documentos.
2. **App de escritorio para Windows y Linux.** Se instala o distribuye como aplicación, tiene icono y ventana propia y contiene la gestión del legado, el registro y el acceso a las cuentas de prueba.
3. **Backend Django con PostgreSQL.** Proporciona autenticación, permisos, persistencia, almacenamiento privado, actividad y los flujos de demostración.

La demo utilizará exclusivamente identidades y contenido ficticios. El almacenamiento y la autorización deben funcionar de verdad. Los pagos, los correos externos y la verificación y entrega por fallecimiento se simularán de forma explícita. Una simulación debe permitir comprobar el recorrido completo dentro del entorno de prueba; no debe convertirse en un botón que conceda acceso sin autorización en el backend.

No encargues dominios, hosting, certificados de firma, proveedores de pago ni servicios con coste. Prepara la configuración y las instrucciones necesarias para publicarlos después. No envíes mensajes reales a terceros.

### 3. Forma de trabajar y orden de prioridades

Primero inspecciona la carpeta, las instrucciones existentes y las herramientas disponibles. Si hay código, consérvalo y adapta la solución. Si está vacía, crea una estructura sencilla y mantenible.

Antes de implementar, escribe una especificación breve en `SPEC.md`, una lista de comprobación en `CHECKLIST.md` y un plan por fases. Distingue requisitos del PDF, decisiones confirmadas y decisiones técnicas que tomes. Explica las decisiones técnicas relevantes y continúa trabajando; solo pregunta si falta información que cambie sustancialmente el producto o impida avanzar.

Ejecuta estas fases:

1. **Base ejecutable:** estructura, configuración, base de datos, migraciones y una app que abre y se comunica con el backend.
2. **Primer recorrido completo:** iniciar sesión, añadir un documento ficticio, crear un destinatario, preparar un paquete y demostrar su acceso autorizado en un caso de prueba aprobado.
3. **Completar los mínimos:** inventario, las cuatro secciones, actividad periódica, permisos, exportación, modalidades de acceso, web de descarga e identidad visual.
4. **Verificación y distribución:** comprobar persistencia y restricciones, corregir fallos y generar los paquetes de escritorio que permita el entorno.
5. **Evolución propia:** una vez superados los mínimos verificables, implementar y comprobar D01, D02 y D03 de la sección 16: ensayo privado, revisión de preparación y guía portable. Después realiza una pasada breve de accesibilidad, claridad, estados de error y rendimiento, sin introducir nuevos módulos que dilaten la entrega.

No sustituyas las primeras cuatro fases por una maqueta. No pospongas funcionalidades obligatorias para desarrollar extras. Mantén `STATUS.md` actualizado para que otra sesión pueda continuar sin reconstruir decisiones.

### 4. Tecnologías y arquitectura

Mantén las tecnologías del PDF:

- React y TypeScript para las interfaces.
- Django y una API bien estructurada para el backend; Django REST Framework es una opción adecuada.
- PostgreSQL como base de datos principal, también en la demostración integrada.
- Electron para distribuir la app de escritorio y reutilizar React y TypeScript.

Puedes usar una herramienta mantenida para estilos, componentes, formularios, pruebas y empaquetado. Elige versiones estables y compatibles, consulta documentación oficial cuando sea necesario y conserva archivos de bloqueo de dependencias. Evita añadir infraestructura que no tenga una función clara en el MVP.

Separa la web pública, el cliente de escritorio y el backend. La web puede reutilizar elementos visuales de la app, pero no debe ofrecer rutas públicas de gestión del legado.

La app se conectará a un backend común. En desarrollo, ofrece una configuración local reproducible; para una demostración compartida, documenta cómo configurar la URL del servidor. No instales PostgreSQL ni herramientas de desarrollo en el ordenador de cada usuario final como parte del cliente. El servicio de actividad debe poder funcionar aunque el cliente de escritorio esté cerrado.

Resuelve y documenta una estrategia coherente de autenticación para Electron. No improvises protocolos de autenticación o criptografía. Si usas tokens, limita su duración, permite su revocación y evita guardarlos en texto plano o exponerlos innecesariamente al renderer. Si usas sesiones con cookies, configura correctamente el origen, las cookies y CSRF. No desactives globalmente medidas de protección para resolver problemas de integración.

### 5. Diseño, marca y experiencia

Quiero una interfaz cálida, clara, profesional y vinculada a la confianza. Usa una paleta como punto de partida:

- Fondo crema suave: `#F7F3EC`.
- Superficies claras: `#FFFDF9`.
- Azul eléctrico para acciones principales y detalles de seguridad: `#2457EB`.
- Azul profundo para títulos y texto: `#17324D`.
- Terracota suave para acentos secundarios: `#C87960`.

Comprueba el contraste de las combinaciones reales y ajusta los tonos si hace falta. Usa tipografía legible, espacio suficiente, botones claros e iconos consistentes. Los errores y los estados deben entenderse sin depender solo del color. Prioriza navegación por teclado, foco visible y etiquetas comprensibles.

Crea un logo vectorial original y sencillo para Legado Digital. Combina un escudo con una referencia sutil a la balanza o al derecho y algún detalle digital, sin saturarlo. Debe funcionar a tamaño pequeño y en una sola tinta. Entrega el SVG, una variante horizontal con el nombre, un símbolo independiente, favicon e iconos de app en los formatos exigidos por el empaquetador. No uses logos ajenos ni imágenes remotas como sustituto permanente.

Como dirección visual propia, piensa en un archivo personal ordenado: documentos, instrucciones y paquetes por persona, con una línea temporal de revisiones. Un documento plegado puede integrarse en el símbolo del escudo y la balanza. El nombre sigue siendo el nombre de trabajo del proyecto; no afirmes que su disponibilidad comercial está comprobada.

La app tendrá menú lateral, navegación consistente y exactamente estos cuatro apartados principales:

1. «Mi legado».
2. «Personas de confianza».
3. «Documentos».
4. «Actividad».

Puedes situar ajustes, ayuda, cuenta y acceso a paquetes recibidos como opciones secundarias. Los perfiles de destinatario y revisor deben tener vistas adaptadas a sus permisos, sin confundirlas con las del titular.

Incluye estados vacíos útiles, indicadores de carga, errores comprensibles, confirmación de acciones destructivas y validación de formularios. Los textos del producto estarán en español natural. Evita lenguaje alarmista, recursos visuales funerarios y promesas absolutas de seguridad o validez jurídica.

### 6. Web pública

La web incluirá:

- Presentación de Legado Digital y su utilidad.
- Explicación sencilla del inventario, los documentos, las personas de confianza y el proceso de revisión.
- Presentación de las dos modalidades: particular y servicio incluido por una aseguradora. Identifica precios y contratación como demostración; no inventes una tarifa comercial aprobada.
- Una explicación breve y precisa de privacidad y seguridad, coherente con lo implementado.
- Apartado de descarga para Windows y Linux con formato, versión y requisitos reales.
- Preguntas frecuentes, ayuda y textos provisionales de privacidad, condiciones y conservación identificados como propios de una demo.

El botón de descarga debe entregar un archivo generado de verdad. Vincula los enlaces a un manifiesto o configuración de versiones que pueda actualizarse. Si un artefacto aún no existe, muestra su estado y desactiva la descarga. No utilices enlaces vacíos, archivos de ejemplo renombrados ni versiones inventadas. Publica el hash SHA-256 del archivo cuando se genere.

La web debe funcionar en distintos tamaños de pantalla, aunque el producto principal sea la app de ordenador. No necesita formularios de contacto que envíen correos reales en este MVP.

Tras implementar los diferenciales de la sección 16, utiliza un mensaje propio como «Tu vida digital, preparada con criterio» y explica el ensayo, la revisión y la guía. Puedes mostrar un ejemplo ilustrativo con paquetes ficticios y distinta visibilidad; identifícalo como ejemplo y no conectes una vista pública a datos privados. No anuncies una función como disponible hasta implementarla. No uses mensajes copiados ni porcentajes ficticios de seguridad.

### 7. Funciones de la aplicación

**Cuenta y acceso**

Implementa registro, inicio y cierre de sesión y recuperación de contraseña comprobable mediante el canal de correo de desarrollo. Utiliza mecanismos mantenidos y almacenamiento seguro de contraseñas. Verifica que cerrar sesión invalide o revoque el acceso según el esquema elegido.

Prepara cuentas ficticias para dos titulares distintos, destinatarios, un revisor y un representante de aseguradora. Facilita su uso en la demo sin dejar credenciales de desarrollo activadas por defecto en una configuración de producción.

**Mi legado**

Permite crear, consultar, modificar y eliminar elementos del inventario. Incluye nombre, categoría, servicio o URL opcional, instrucciones y fechas. Propón categorías como redes sociales, suscripciones, fotografías, documentos y otros servicios. Permite buscar y filtrar el inventario.

Representa de forma estructurada la acción que desea preparar el titular, por ejemplo conservar, solicitar cierre o mantener sin compartir, junto con el responsable previsto y la última fecha de revisión. Elige un modelo sencillo que evite decisiones incompatibles para el mismo elemento. Son instrucciones del plan: seleccionar una acción no ejecuta cambios en servicios externos ni determina quién es heredero legal.

No pidas contraseñas de terceros, códigos de recuperación, claves privadas ni frases semilla como requisito de la demo. Incluye una referencia complementaria a Bitwarden y un campo opcional de indicaciones, sin integrarlo ni importar secretos. Los archivos `.env` son para configuración técnica del proyecto, no una forma de entregar credenciales a familiares.

Permite crear paquetes por destinatario con un título, un mensaje y una selección explícita de documentos o instrucciones. El propietario debe poder ver qué recibiría cada persona antes de cualquier entrega de prueba.

**Personas de confianza**

Permite añadir y editar contactos, invitarlos dentro del entorno de prueba, aceptar o rechazar la invitación y revocarla. Distingue ser persona de confianza de tener permiso para recibir un paquete. Una invitación aceptada no permite leer el legado del titular.

Vincula al destinatario autenticado mediante un mecanismo validado; escribir el correo de otra persona no debe conceder acceso por sí solo. Explica en la interfaz el alcance de cada permiso.

**Documentos**

Implementa subida, listado, edición de datos descriptivos, descarga autorizada y eliminación. Admite inicialmente PDF, TXT, JPG y PNG; establece un límite razonable, por ejemplo 20 MB por archivo, y compruébalo en el servidor.

Valida extensión, tipo y nombre; evita rutas manipuladas y contenido ejecutable. No renderices HTML ni scripts aportados como documentos. Guarda los archivos fuera de ubicaciones públicas y sirve sus descargas solo después de comprobar los permisos. Un enlace de almacenamiento conocido no debe permitir saltarse la autorización.

La subida debe almacenar bytes reales cifrados. Comprueba que al descargar se recupera el archivo original y que sigue disponible después de reiniciar los servicios. Define qué ocurre si se elimina o modifica un documento incluido en un paquete; no dejes referencias rotas ni amplíes accesos accidentalmente.

**Actividad**

Muestra la última confirmación de actividad, la próxima comprobación, los avisos y el estado de cualquier revisión de prueba. Incluye una acción clara «Estoy bien / Confirmar actividad».

Programa comprobaciones y avisos desde el backend. Usa un planificador sencillo y reproducible, con intervalos configurables para la demostración. Una tarea periódica debe ser idempotente: repetirla no puede duplicar avisos, revisiones o entregas.

Proporciona una forma restringida de simular el paso del tiempo en el entorno de pruebas, sin esperar días ni depender de que una pantalla esté abierta. Esta herramienta no debe permitir a un usuario normal manipular el tiempo o los estados en una configuración de producción.

### 8. Revisión y entrega de prueba

Define una máquina de estados y las transiciones autorizadas. Debe poder representarse un recorrido como:

`Activo -> Confirmación pendiente -> Avisos -> Revisión pendiente -> Revisión en curso -> Aprobación de prueba -> Entrega de prueba`.

Incluye cancelación y rechazo cuando corresponda. Estas transiciones se validan en el backend.

Reglas obligatorias:

- La inactividad solo puede generar avisos y una revisión. Nunca basta para aprobar o entregar.
- Un destinatario no puede aprobar su propia solicitud de acceso usando sus permisos de destinatario.
- La aseguradora no tiene atribuciones para aprobar entregas ni consultar contenido privado.
- El revisor accede a los datos mínimos del caso de revisión, no a una vista general de los documentos o mensajes privados.
- La aprobación de prueba exige una acción explícita de un revisor autorizado y el registro de una evidencia ficticia de verificación. Identifícala como simulación, sin presentarla como verificación real de un fallecimiento.
- Si el titular confirma actividad antes de la entrega, cancela el proceso pendiente e invalida las aprobaciones que pudieran permitir una entrega posterior de ese caso.
- El destinatario autenticado recibe únicamente el paquete que le corresponde y solo después de la entrega autorizada de prueba.
- Fija la versión o selección entregada para que añadir documentos a posteriori no amplíe automáticamente lo que puede consultar el destinatario.
- Revocar permisos debe impedir accesos futuros según la política definida. No prometas recuperar copias que alguien ya haya descargado.
- Registra las acciones relevantes sin copiar el contenido de documentos, mensajes o secretos a los registros.

La simulación completa se realizará en un entorno aislado con datos ficticios. No habilites una entrega real por fallecimiento como consecuencia de ejecutar la demo ni presentes este procedimiento como listo para operar con personas reales.

### 9. Modalidades de acceso y aseguradoras

Modela una modalidad particular y otra asociada a una aseguradora ficticia. La asociación o activación del servicio será demostrable y no permitirá obtener privilegios sobre el contenido.

El representante de la aseguradora podrá consultar únicamente la información contractual mínima necesaria de los servicios de prueba de su propia organización, como referencia y estado de activación. No tendrá permiso sobre inventarios, archivos, paquetes, mensajes, claves o exportaciones privadas. Compruébalo mediante solicitudes directas a la API, no solo ocultando pantallas.

Los cobros y renovaciones se simulan. No conectes una pasarela de pago ni hagas cargos reales. Muestra el estado de prueba de forma clara.

### 10. Cifrado, permisos y datos

Escribe un modelo breve de amenazas y de acceso. Para el MVP implementa cifrado autenticado de documentos en el servidor mediante una biblioteca mantenida, por ejemplo AES-GCM con claves adecuadas, nonces únicos y un formato versionado. Protege también el contenido de los mensajes y las notas privadas. Explica qué metadatos permanecen sin cifrar y por qué.

Mantén las claves fuera del repositorio, de PostgreSQL y de los archivos cifrados. Separa las claves de cifrado de la clave de configuración de Django. Genera y conserva las claves de desarrollo de forma reproducible sin regenerarlas en cada arranque. Documenta su copia de seguridad y las consecuencias de perderlas.

Este modelo es cifrado en el servidor: el servicio que dispone de las claves puede descifrar para usuarios autorizados. No lo anuncies como cifrado de extremo a extremo, conocimiento cero o imposibilidad técnica de acceso por el operador. El acceso de las aseguradoras se impide con permisos del backend y separación de funciones. Si propones otro modelo, justifica cómo se recuperan las claves y cómo accede un destinatario antes de cambiarlo.

Aplica autorización a cada objeto y operación: listas, detalles, subidas, descargas, exportaciones, paquetes y casos de revisión. Un usuario no puede acceder al contenido de otro cambiando un identificador. Usa denegación por defecto y verifica también restricciones entre organizaciones.

Separa explícitamente usuarios, inventario, contactos/invitaciones, documentos, paquetes, relaciones con destinatarios, comprobaciones, revisiones, concesiones de acceso, modalidades de servicio y eventos de auditoría. Usa restricciones de integridad y transacciones en las operaciones que alteren estados y permisos.

Utiliza validación del lado del servidor y controles adecuados frente a inyección, XSS, CSRF cuando corresponda, intentos de acceso repetidos y subidas abusivas. Nunca almacenes contraseñas de inicio de sesión en texto plano ni expongas secretos en respuestas o logs.

En Electron desactiva la integración de Node en el renderer, activa aislamiento de contexto y sandbox y mantén `webSecurity`. Define una CSP restrictiva, controla navegación y ventanas externas y valida el origen de los mensajes IPC. Expón solo las operaciones necesarias a través de una interfaz estrecha. No aceptes URLs arbitrarias para ejecutar acciones privilegiadas. En Linux, si se guardan credenciales, detecta la disponibilidad de un almacén seguro y evita una degradación silenciosa a almacenamiento en texto plano.

Usa HTTPS fuera del desarrollo local. Distingue configuración de desarrollo y de publicación. Los datos, claves y archivos de la demo no deben mezclarse automáticamente con un entorno real.

### 11. Exportación y conservación

Permite al titular exportar sus propios datos y documentos en formatos utilizables, por ejemplo JSON y archivos originales dentro de un ZIP. La exportación exige autenticación y los permisos del propietario; no debe incluir claves del servidor, archivos `.env` o contenido de otras cuentas. Explica si el archivo exportado contiene documentos sin cifrar para que el usuario decida dónde guardarlo.

Incluye información comprensible sobre conservación, cancelación de la modalidad y cierre del servicio. En el MVP no hay contrato comercial real: los plazos que propongas deben identificarse como propuestas de prueba, no como obligaciones legales aprobadas. Define cómo se avisa y cómo puede exportarse antes de un borrado. No implementes borrado automático por un impago ficticio ni prometas conservación indefinida.

Incluye borrado de contenido propio con confirmación y documenta el tratamiento de referencias y copias de seguridad. No anuncies un cumplimiento jurídico certificado que no se haya evaluado.

### 12. Ejecución local y empaquetado

Prepara un entorno de desarrollo reproducible. Una opción preferida es Docker Compose para Django, PostgreSQL, volúmenes privados, el planificador y un buzón de correo de desarrollo si lo utilizas. Elige un solo flujo principal sencillo y explica las alternativas solo si son necesarias.

Proporciona:

- Variables de ejemplo sin secretos reales y un procedimiento que genere lo necesario para la demo.
- Migraciones y datos ficticios iniciales mediante un comando explícito e idempotente.
- Instrucciones separadas y verificadas para PowerShell en Windows y terminal en Linux, adaptadas a los comandos que realmente implementes.
- Comandos para arrancar el backend y la web, abrir la app en desarrollo, ejecutar comprobaciones y generar los instaladores.
- Volúmenes persistentes y una prueba de reinicio que no elimine los datos ni las claves.
- Configuración clara de la URL del backend. La app instalada debe mostrar un error útil si el servidor no está disponible; no simular una conexión correcta.

Genera un instalador de Windows y al menos un formato de distribución para Linux, por ejemplo AppImage. Especifica arquitecturas y distribuciones de Linux probadas; no prometas compatibilidad universal. El usuario final no debe necesitar Node, Python ni PostgreSQL para abrir el cliente instalado, aunque sí un backend accesible.

Si el entorno actual no permite construir o probar una plataforma, deja preparada una tarea de CI nativa o instrucciones reproducibles para ella. Un script de empaquetado o una configuración de CI no equivalen a un instalador generado ni a una instalación probada. Refleja cada estado por separado y termina el resto de tareas que sí puedas realizar.

La firma de binarios puede quedar como configuración pendiente si no hay certificados. No afirmes que un instalador está firmado. No desactives protecciones del sistema operativo para ocultar esa situación.

### 13. Qué debes comprobar

Escribe pruebas que verifiquen comportamiento y límites importantes. Ejecuta las que permita tu entorno, corrige los fallos y conserva evidencia breve del resultado. Incluye al menos:

1. Registro, acceso, cierre de sesión y recuperación mediante el canal de desarrollo.
2. Creación, edición y borrado de un elemento del inventario con persistencia después de reiniciar.
3. Subida, cifrado y descarga de un documento; comparar los bytes o el hash del original y la descarga. Verificar que los bytes persistidos no sean el documento en claro.
4. Fallo seguro si falta una clave o un archivo cifrado está manipulado; no devolver contenido parcial ni secretos.
5. Un titular no puede listar, leer, descargar, modificar o exportar contenido del otro, incluso cambiando IDs en la API.
6. Una persona invitada o un destinatario no ve contenidos antes de una entrega autorizada.
7. La inactividad y los avisos no provocan una entrega. Ejecutar dos veces el planificador no duplica efectos.
8. Solo el revisor autorizado puede aprobar el caso ficticio. Una confirmación de actividad previa a la entrega cancela el caso pendiente.
9. Después de la entrega de prueba, cada destinatario solo recibe el paquete y la versión asignados. No accede a los del otro.
10. Una aseguradora no puede consultar contenidos privados ni exportarlos ni aprobar entregas; tampoco puede acceder a contratos de otra organización.
11. La exportación contiene los datos previstos del titular y excluye secretos y datos ajenos.
12. Los archivos no permitidos o demasiado grandes se rechazan correctamente.
13. El frontend presenta estados vacíos, guardado, validación y errores, y permite completar los recorridos principales con teclado.
14. La app abre en su ventana y gestiona correctamente la desconexión del backend.
15. La web muestra las descargas disponibles y cada enlace activo entrega el artefacto y hash correctos.
16. Las compilaciones, la comprobación de tipos y las pruebas del proyecto pasan. Ejecuta las comprobaciones de configuración de Django que correspondan al entorno; para un perfil de publicación, documenta también el resultado de `check --deploy` sin confundirlo con una auditoría completa.

Combina pruebas de backend y recorridos de interfaz. Usa pruebas de Electron o una comprobación manual reproducible para la ventana y los paquetes cuando no dispongas de automatización nativa. No declares ejecutada una prueba por haber escrito su código.

### 14. Lista mínima de aceptación

Convierte esta tabla en `CHECKLIST.md` y úsala como puerta de salida del MVP:

| ID | Mínimo exigido | Evidencia de cumplimiento |
| --- | --- | --- |
| M01 | Web de presentación propia. | Arranca, explica el producto y se adapta a varios tamaños. |
| M02 | Descarga de la app desde la web. | Un enlace activo entrega un artefacto real con versión y hash correctos. |
| M03 | Cliente Windows. | Registrar por separado construcción, apertura e instalación probadas o pendientes. |
| M04 | Cliente Linux. | Artefacto generado y apertura probada en el entorno o distribución identificada. |
| M05 | Frontend, API y PostgreSQL conectados. | Recorrido completo con persistencia tras reiniciar. |
| M06 | Cuentas y permisos. | Acceso y recuperación de prueba; aislamiento entre los dos titulares. |
| M07 | Cuatro apartados del PDF. | Navegación y acciones funcionales en Mi legado, Personas de confianza, Documentos y Actividad. |
| M08 | Inventario digital. | Crear, consultar, editar, eliminar, buscar y filtrar. |
| M09 | Personas de confianza. | Invitación, aceptación y revocación de prueba sin acceso prematuro. |
| M10 | Documentos privados cifrados. | Subida y descarga equivalentes; cifrado y autorización comprobados. |
| M11 | Paquetes y mensajes por destinatario. | Selección explícita y acceso limitado al paquete correspondiente. |
| M12 | Comprobaciones periódicas. | Planificador backend y confirmación de actividad funcionales. |
| M13 | Avisos y revisión. | Simulación temporal; la inactividad no libera información. |
| M14 | Entrega controlada de prueba. | Revisión y aprobación ficticias; prueba de los permisos antes y después. |
| M15 | Dos modalidades de acceso. | Particular y aseguradora ficticia, con separación de funciones. |
| M16 | Privacidad frente a aseguradoras. | Solicitudes directas a contenidos y exportaciones rechazadas. |
| M17 | Exportación. | Archivo utilizable del titular sin secretos del servidor ni contenido ajeno. |
| M18 | Conservación y salida del servicio. | Política de prueba clara, vía de exportación y ausencia de borrado por impago ficticio. |
| M19 | Bitwarden complementario. | Ayuda y referencia opcional; no se solicitan secretos de otras cuentas. |
| M20 | Diseño e identidad visual. | Tonos cálidos y azul eléctrico, logo utilizable y estados de interfaz completos. |
| M21 | Alcance honesto de la demo. | Datos ficticios, simulaciones identificadas y ausencia de cobros o entregas reales. |
| M22 | Ejecución, pruebas y documentación. | Pasos reproducibles, resultados reales y limitaciones identificadas. |

Para cada fila usa estados como `pendiente`, `en curso`, `implementado sin verificar`, `verificado` o `bloqueado externamente`. Añade el comando, prueba o procedimiento usado y su resultado. No marques todo el MVP como terminado si queda un mínimo sin verificar; entrega una explicación precisa y la siguiente acción para resolverlo.

### 15. Documentación, continuidad y entrega

Entrega el código y estos documentos concisos:

- `README.md`: qué incluye, requisitos y pasos para ejecutarlo en Windows y Linux.
- `SPEC.md`: alcance, decisiones, arquitectura, permisos, estados y límites de la demo.
- `CHECKLIST.md`: los mínimos y su evidencia real.
- `STATUS.md`: lo terminado, lo pendiente y la siguiente acción concreta.
- `SECURITY.md`: modelo de cifrado, claves, autenticación, amenazas y límites conocidos.
- Instrucciones de publicación y empaquetado, en el README o en un documento corto adicional.

Crea o actualiza un `CLAUDE.md` breve, con los comandos de trabajo reales y las reglas que deban mantenerse entre sesiones. Enlaza la especificación y la lista de comprobación en vez de duplicar todo este prompt.

Al terminar, informa de:

1. Qué se puede hacer ya y cómo arrancarlo.
2. Qué comprobaciones has ejecutado y cuáles no.
3. Qué instaladores has generado y en qué sistemas se han probado.
4. Qué requisitos siguen pendientes y por qué, si los hay.
5. Qué mejoras has realizado después de los mínimos, o cuáles quedan propuestas.

Incluye también el estado de D01-D03 y la evidencia de cada una si has llegado a la fase de evolución.

La prioridad final es que el producto tenga frontend, backend y datos conectados, controles de acceso funcionales y una demostración coherente. Explicar cómo se haría una función o dejar un botón sin implementación no satisface un mínimo.

### 16. Evolución propia después de los mínimos

Estas funciones concretan la diferenciación propuesta. No reemplazan ninguno de los mínimos M01-M22. Añádelas a `CHECKLIST.md` como una segunda etapa y aplica los mismos estados y requisitos de evidencia.

**D01. Ensayo privado por destinatario**

Dentro de «Mi legado», permite seleccionar a una persona y «Ver lo que recibiría». El titular obtiene una previsualización de su paquete planificado: documentos, mensajes e instrucciones incluidos. Explica que esta selección todavía no supone una entrega ni un acceso actual del destinatario.

Implementa la selección desde el backend reutilizando el resolvedor de paquetes y sus reglas de alcance, con una operación de previsualización autorizada solo al titular de esos datos. No suplantes la sesión del destinatario ni concedas privilegios para hacer el ensayo. La previsualización no puede enviar mensajes, crear concesiones, aprobar revisiones o cambiar estados de entrega. Si registras su consulta, usa solo un evento informativo sin contenido sensible.

Comprueba con dos destinatarios que cada proyección contiene exclusivamente su selección y que el ensayo deja inalterados permisos, invitaciones, notificaciones y entregas. Un usuario ajeno no puede previsualizar cambiando los IDs. Distingue esta vista planificada del contenido ya entregado en una simulación autorizada.

**D02. Revisión de preparación explicable**

También dentro de «Mi legado», presenta una lista de asuntos pendientes calculada sobre los datos reales del plan. Implementa como mínimo estas reglas:

- Elemento del inventario sin instrucciones o sin acción prevista.
- Paquete sin destinatario, o con un destinatario cuya invitación no está aceptada.
- Selección de un documento que ya no está disponible, cuando el modelo permita esa situación.
- Instrucciones cuya revisión haya superado el intervalo configurable de la demo.

Cada aviso debe indicar el motivo y ofrecer una acción concreta para corregirlo. Evita que un mismo problema aparezca multiplicado sin necesidad. Al modificar el dato, vuelve a evaluar el estado. Si una restricción de integridad impide una referencia inválida, prueba ese rechazo en lugar de fabricar una incidencia imposible.

Usa reglas deterministas sobre campos estructurados. No envíes documentos a servicios de IA ni pretendas detectar contradicciones legales o semánticas dentro de cualquier texto libre. La evaluación no cambia destinatarios, permisos o entregas. Describe los estados como preparación del plan; no calcules porcentajes de validez jurídica o de seguridad.

Comprueba las reglas individualmente y prueba que resolver un aviso actualiza la lista sin efectos sobre el proceso de entrega.

**D03. Guía portable de continuidad**

Amplía la exportación ya existente con una guía legible en PDF o HTML autocontenido. Debe describir el plan seleccionado, los responsables, las acciones previstas, los documentos pertinentes y las tareas pendientes. Incluye fecha, versión y el alcance de la copia. Distingue las instrucciones personales de los trámites externos que alguien tendrá que realizar.

El titular puede exportar su propio plan y elegir qué documentos añade. Un destinatario solo puede generar la guía del paquete y la versión que ya le hayan sido entregados y autorizados en el entorno de prueba. Ni su guía ni sus metadatos deben revelar contenidos, nombres de archivos o destinatarios privados ajenos a su concesión.

La guía debe abrirse con el backend apagado y sin enlaces necesarios a servicios privados. Si es HTML, escapa el contenido del usuario y evita scripts o recursos remotos. Mantén JSON y documentos originales en la exportación cuando corresponda, con rutas seguras. No incluyas tokens de acceso, claves de servidor ni archivos de configuración.

Puedes generar un manifiesto de archivos y hashes para comprobar integridad de la copia. No lo presentes como certificado jurídico, firma notarial, prueba independiente de autoría o sello de tiempo cualificado. Identifica cuándo la copia contiene documentos sin cifrar.

Comprueba la lectura sin servidor, la coherencia de versión, la exportación de dos destinatarios distintos y el rechazo de la operación antes de una entrega autorizada.

**Caso de demostración para unir las tres funciones**

Usa a una titular ficticia, Ana, con dos destinatarios: Luis recibe una carpeta de fotografías y Marta recibe instrucciones de suscripciones. Añade un diario sin destinatario y excluido de las entregas. La revisión avisa de una invitación pendiente; el ensayo permite comprobar cada selección sin activar acceso; la exportación crea la guía adecuada. Simula después una revisión cancelada al confirmar actividad y otra aprobada únicamente como caso ficticio. Cada destinatario solo ve su paquete entregado. No utilices identidades reales.

**Límites de esta evolución**

No añadas a esta primera versión una red social, memoriales públicos, avatares de fallecidos, blockchain o asesoramiento jurídico automatizado para aparentar más amplitud. Tampoco publiques un panel de gestión o recepción en la web: se mantiene la decisión de gestionar desde la app. Explica que el cliente de escritorio necesita un backend accesible y que el uso por destinatarios en la demo requiere un ordenador compatible. No anuncies acceso universal desde cualquier dispositivo.

### 17. Versiones 2.0 y 3.0: planificar, sin implementar ahora

Registra estas ideas en `ROADMAP.md`, sin convertirlas en mínimos M01-M22 o D01-D03, sin añadir botones que aparenten funciones activas y sin consumir APIs o desplegar agentes. No abras nuevos servicios hasta que se encargue la versión correspondiente.

**2.0: asistente de trámites y protección de la cuenta**

- Planifica un asistente para «¿Qué hago cuando fallece alguien?», accesible como ayuda secundaria dentro de la app. Debe ser útil aunque el fallecido no tuviera un legado registrado; orientar no concede acceso a sus documentos.
- Preguntará lo mínimo que cambie el recorrido: país, territorio aplicable, situación y gestiones ya realizadas. Las respuestas darán un siguiente paso claro, documentación, enlace oficial y fecha de revisión. Requisitos y plazos deben apoyarse en contenido oficial vigente y pertinente.
- Usará contenido seleccionado y versionado de Justicia, Seguridad Social y organismos competentes. Si falta información o hay fuentes incompatibles, indicará el límite. No actuará como abogado automático ni presentará, pagará o firmará trámites.
- No enviará documentos del legado a un modelo por defecto ni tendrá herramientas para cambiar permisos, aprobar fallecimientos o entregar paquetes. Define separación entre orientación, datos privados y decisiones de acceso.
- Prevé una lista personal de tareas. Marcar una tarea como hecha será una anotación del usuario, no prueba de resolución administrativa. Proveedor, costes, privacidad e historial se decidirán antes de integrar un modelo real.
- Planifica MFA y validación de contraseñas al establecerlas o cambiarlas. La base de datos conservará hashes de autenticación con sal y coste adecuado, nunca contraseñas recuperables para que un agente las escanee. No intentes comparar directamente esos hashes con catálogos de otro algoritmo.
- Para detectar contraseñas expuestas, valora Pwned Passwords con consulta parcial y comparación local, respetando las restricciones de privacidad de la hoja de ruta. Distingue coincidencia, ausencia en el conjunto consultado y servicio no disponible; no prometas invulnerabilidad.
- La función se refiere a la contraseña de acceso de nuestra app. No amplíes el servicio a recopilar claves de cuentas ajenas o la contraseña maestra de Bitwarden.
- Prevé avisos seleccionados de fuentes oficiales de INCIBE con procedencia, fecha, estado de sincronización y recomendación comprensible. No publiques toda vulnerabilidad como afectación confirmada del usuario ni anuncies una colaboración oficial inexistente.

**3.0: monitorización y procesos automáticos limitados**

- Valora Wazuh o una solución equivalente para registros, integridad e inventario de infraestructura propia. No lo presentes como comprobador de contraseñas filtradas ni lo instales implícitamente en los ordenadores de los clientes.
- Mantén la consola técnica separada del producto. Minimiza registros y excluye documentos, mensajes, contraseñas y tokens. Configura retención y acceso. La herramienta no sustituye permisos, cifrado, revisión de dependencias y recuperación.
- Propón procesos concretos: actualización de fuentes oficiales, preparación de avisos y clasificación de eventos. Usa tareas programadas convencionales cuando sean suficientes; no todos necesitan IA.
- Los procesos trabajan con permisos mínimos y herramientas delimitadas. No pueden descifrar el legado por iniciativa propia, decidir fallecimientos, modificar destinatarios, cambiar producción o enviar comunicaciones externas fuera de lo autorizado. Los cambios sensibles requieren una aprobación real registrada.
- Trata páginas y boletines recuperados como datos no confiables para dar instrucciones al agente. Prevé revisión de cambios materiales en información jurídica o de seguridad y registra qué fuente originó cada recomendación.
- Si se considera monitorizar exposición de un correo, diseñarlo como función separada con verificación, información al usuario, autorización y proveedor adecuado. Un correo mencionado en una filtración no prueba una intrusión en nuestra base de datos.

Antes de operar con clientes reales habrá que preparar la seguridad y la monitorización necesarias, con independencia del número de versión. No se prometerá seguridad máxima ni ausencia de incidentes.

**Nombre y alcance**

Mantén el nombre actual como provisional. Existen candidatos creativos en la hoja de ruta, pero ninguno tiene disponibilidad de marca o dominio confirmada. No renombres a una opción concreta sin que el usuario la elija. Conserva las decisiones actuales de web de presentación y descarga, clientes Windows/Linux y gestión dentro de la app.

Empieza inspeccionando la carpeta y preparando la especificación y la lista de comprobación. Después implementa, ejecuta, verifica y corrige hasta completar todo lo que permita el entorno, manteniendo visibles los bloqueos reales.

**FIN DEL PROMPT PARA CLAUDE CODE**

---

## Instrucciones sencillas

Estas son reglas cortas para reforzar el objetivo. Puedes pegarlas después del prompt o pedir que Claude las conserve, junto con sus comandos reales, en el `CLAUDE.md` del proyecto.

```text
OBJETIVO: construir y comprobar Legado Digital, primero como versión de prueba.

1. Programa archivos reales y ejecuta el proyecto. La entrega debe funcionar.
2. Haz una web de presentación y descarga, y una app propia para Windows y Linux.
3. La gestión del legado se hace en la app. Conecta su frontend con Django y PostgreSQL.
4. Conserva las cuatro secciones del PDF y el diseño cálido con azul eléctrico.
5. Completa primero todos los mínimos de CHECKLIST.md; después mejora.
6. Una función está completa cuando funciona en la interfaz, en el backend y al guardar datos.
7. Comprueba permisos, cifrado y persistencia. Ocultar botones no protege los datos.
8. Usa datos ficticios y simula pagos, correos externos y revisión/entrega por fallecimiento.
9. La inactividad nunca entrega información y la aseguradora nunca ve el contenido privado.
10. Cada botón debe hacer lo que indica. Una descarga activa debe entregar un instalador real.
11. No marques como verificado algo que no hayas probado ni anuncies seguridad que no exista.
12. Si algo falla, corrígelo y comprueba el resultado. Registra los bloqueos que no puedas resolver.
13. Explica con pasos sencillos cómo ejecutar, probar y empaquetar en Windows y Linux.
14. Mantén STATUS.md al día para continuar en otra sesión sin empezar de cero.
15. Tras comprobar los mínimos, implementa y prueba D01-D03: ensayo privado, revisión de preparación y guía portable.
16. Mejora la interfaz, la accesibilidad y los errores sin romper funciones. No copies textos o diseños de competidores.
17. El chatbot, los avisos conectados y Wazuh pertenecen al ROADMAP de 2.0/3.0: no los implementes en la primera demo.
18. Conserva la marca como provisional hasta que el usuario elija un nombre y se compruebe su disponibilidad.
```

## Cómo comprobar tú que la primera versión sirve

1. Arranca los servicios siguiendo el README y abre la app.
2. Entra con un titular ficticio, crea un elemento y sube un PDF de prueba.
3. Cierra y vuelve a abrir los servicios sin borrar volúmenes: los datos deben seguir ahí.
4. Añade un destinatario y prepara un paquete. Antes de la entrega, ese destinatario no debe poder leerlo.
5. Simula inactividad. Debe generar avisos y revisión, manteniendo el contenido cerrado.
6. Realiza una aprobación ficticia con la cuenta de revisor y comprueba la entrega de prueba del paquete correcto.
7. Prueba también que confirmar actividad antes de la entrega cancela el caso pendiente.
8. Accede con otro titular o con la aseguradora ficticia: no deben poder consultar el contenido privado del primero.
9. Exporta la información del titular y comprueba que contiene los documentos esperados.
10. Abre la web y descarga el paquete disponible. Comprueba la app en cada sistema que tengas a tu alcance y conserva como pendientes las plataformas que aún no se hayan probado.

Después de completar los mínimos, comprueba los tres diferenciales: el ensayo no concede acceso, la revisión detecta y resuelve datos pendientes y la guía de cada destinatario se abre sin servidor y sin revelar contenido ajeno.

Esta revisión práctica complementa las pruebas automatizadas. No certifica que el servicio esté listo para operar con datos sensibles de clientes reales.

## Mensaje para continuar en otra sesión

```text
Lee CLAUDE.md, SPEC.md, CHECKLIST.md y STATUS.md. Continúa Legado Digital desde
la siguiente tarea pendiente. Primero resuelve los mínimos implementables que
falten y comprueba sus resultados. Conserva los datos y las decisiones del proyecto.
Si todos los mínimos ya están verificados, realiza la siguiente mejora priorizada
de D01-D03 y ejecuta las comprobaciones afectadas. Si también están completos,
mejora accesibilidad, claridad y errores sin ampliar el alcance.
Actualiza CHECKLIST.md y STATUS.md.
```

## Documentación oficial consultada

- Claude Code, buenas prácticas: https://code.claude.com/docs/en/best-practices
- Claude Code, instrucciones del proyecto: https://code.claude.com/docs/en/memory
- Electron, seguridad: https://www.electronjs.org/docs/latest/tutorial/security
- Django, seguridad: https://docs.djangoproject.com/en/5.2/topics/security/
- Django, comprobaciones antes de publicar: https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/

Las referencias sirven de base; al implementar, Claude debe consultar la documentación correspondiente a las versiones que realmente elija.

## Referencias de la comparación del producto

- Occident, servicio: https://www.occident.com/servicio/legado-digital
- Acceso público de Occident, que enlaza condiciones de Mi Legado Digital: https://milegadodigital.occident.com/login
- Mi Legado Digital: https://www.milegadodigital.com/
- Oferta para aseguradoras: https://www.milegadodigital.com/aseguradoras/
- FAQ y procedimiento anunciado: https://soporte.milegadodigital.com/faqs-preguntas-frecuentes/
- Seguridad anunciada: https://www.milegadodigital.com/seguridad/

Son referencias para analizar el mercado, no materiales que deban copiarse a la aplicación. Se han revisado páginas públicas; no se ha auditado ni probado la plataforma privada de esos servicios.

## Referencias para la planificación futura

- Ministerio de Justicia: https://sede.mjusticia.gob.es/es/tramites/certificado-actos-ultima
- Django, contraseñas: https://docs.djangoproject.com/en/5.2/topics/auth/passwords/
- NIST, autenticadores: https://pages.nist.gov/800-63-4/sp800-63b/authenticators/
- Pwned Passwords, documentación: https://haveibeenpwned.com/API/v3
- Wazuh, capacidades: https://documentation.wazuh.com/current/user-manual/capabilities/vulnerability-detection/how-it-works.html
- INCIBE, ciudadanía: https://www.incibe.es/ciudadania/avisos
- INCIBE-CERT, avisos: https://www.incibe.es/incibe-cert/alerta-temprana/avisos
- OEPM, búsqueda de marcas: https://consultas2.oepm.es/LocalizadorWeb/
