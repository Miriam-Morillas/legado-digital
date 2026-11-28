# Hoja de ruta: versiones 2.0 y 3.0 (solo planificación)

Actualizado: 21 de noviembre de 2026. Basado en la planificación del Proyecto («Evolución del proyecto: asistente de trámites, protección y nombre»).

**Nada de este documento se implementa en la primera demo**, salvo dos piezas que la persona responsable decidió adelantar el 25-11-2026 (SPEC §11 quater): el asistente de orientación con respuestas preparadas (sin IA) y los avisos públicos de INCIBE. No son mínimos M01-M22 ni D01-D03, no habrá botones que aparenten funciones activas, no se consumirán APIs ni se desplegarán agentes y no se abrirán servicios nuevos hasta que se encargue la versión correspondiente. El nombre «Legado Digital» sigue siendo provisional.

## Orden propuesto

| Etapa | Objetivo | Contenido |
| --- | --- | --- |
| 1.0 | Una demo funcional y comprobable. | M01-M22 y después D01-D03. Datos ficticios y controles reales de acceso, cifrado y persistencia. |
| 2.0 | Orientación y protección de la cuenta. | Asistente de trámites con fuentes, lista personal de tareas, comprobación de contraseñas al establecerlas y avisos de seguridad seleccionados. (Adelantados a la demo: asistente con respuestas preparadas, avisos de INCIBE, MFA con TOTP y, autorizada el 28-11-2026, la comprobación de contraseñas expuestas por k-anonimato. Recuperación asistida hecha para la demo; pendiente para la versión real: correo saliente y revisoras con MFA.) |
| 3.0 | Operación y automatización con capacidad. | Monitorización de infraestructura (Wazuh o equivalente), clasificación de incidentes y tareas automáticas con permisos limitados. Valorar avisos de exposición de correo con autorización. |

La numeración ordena las demostraciones. Antes de tratar datos de clientes reales hay que preparar y comprobar la operación segura, incluida la monitorización elegida, con independencia del número de versión.

## 2.0: asistente de trámites

- Acceso secundario «Necesito orientación» dentro de la app. Útil aunque la persona fallecida no usara el producto. Orientar **no** concede acceso a ningún legado.
- Pregunta una cosa cada vez y solo lo que cambia el recorrido: país, territorio, qué se ha hecho ya, relación o representación cuando el trámite la requiera. No pide DNI, contraseñas ni documentos para una explicación general.
- Cada respuesta incluye: un siguiente paso prioritario en lenguaje sencillo; para qué sirve y qué documentación exige la fuente; dónde se tramita, con enlace oficial; plazos solo si los respalda una fuente vigente y aplicable; fecha de revisión y opción de guardar la tarea.
- Lista de tareas con «pendiente», «en curso» y «hecho». Marcar «hecho» es una anotación del usuario, no prueba de que la Administración haya resuelto nada.
- Primer alcance: España (certificados, seguros, prestaciones y organización de gestiones). Conflictos sucesorios, supuestos internacionales o análisis de derechos concretos se derivan a un profesional u organismo competente.
- Fuentes iniciales: Ministerio de Justicia, Seguridad Social, Punto de Acceso General y organismos autonómicos. Ejemplo de la precisión exigida: la sede de Justicia indica que el certificado de últimas voluntades no puede solicitarse hasta pasados 15 días hábiles desde el fallecimiento (comprobado en la sede el 21-11-2026). El asistente enlaza la regla y comprueba su aplicabilidad; no la convierte sin más en una fecha calculada.
- No es abogado automático ni tramitador: no declara herederos, no presenta, no firma, no paga tasas, no accede a cuentas del fallecido y una conversación no activa revisiones ni entregas.
- Construcción: base de contenido oficial seleccionada y versionada; recuperación limitada al territorio y procedimiento; el modelo redacta sobre ese material y enlaza las fuentes. Si falta cobertura o hay discrepancias, lo dice. La información recuperada es contenido, no instrucciones para el agente; los permisos del backend impiden acceder a secretos o cambiar concesiones aunque el modelo reciba una instrucción maliciosa.
- No se envían documentos del legado, contraseñas ni conversaciones privadas al proveedor del modelo por defecto. Política clara de historial, conservación y eliminación. Proveedor, costes y condiciones se deciden antes de integrar una API real; la cuenta con la que se programa no es la credencial del chatbot. Una demo puede usar respuestas de prueba identificadas.
- Prueba de salida: distintos territorios, documentos ya obtenidos, preguntas sin contexto, fuentes desactualizadas, solicitudes fuera de alcance; el asistente no inventa plazos ni citas, no expone datos ajenos y no cambia permisos. Antes del uso real, una persona con conocimientos jurídicos revisa los recorridos publicados.

## 2.0: protección de la cuenta (tres comprobaciones distintas)

| Pregunta | Tratamiento | Qué no demuestra |
| --- | --- | --- |
| ¿La contraseña elegida es débil o conocida como expuesta? | Validación al establecerla o cambiarla, reglas razonables y lista de contraseñas comprometidas. | Que una cuenta concreta haya sido atacada. |
| ¿Un correo aparece en una filtración conocida? | Función futura independiente: verificación de titularidad, información al usuario y proveedor adecuado. | La contraseña actual ni una intrusión en nuestra app. |
| ¿Nuestra infraestructura muestra una vulnerabilidad o actividad sospechosa? | Monitorización, registros técnicos, inventario y respuesta a incidentes. | Que todos los incidentes se detecten. |

- La base de datos guarda un hash de contraseña con sal y coste adecuado con los mecanismos mantenidos de Django (Argon2 es una opción soportada). No se guardan contraseñas recuperables para que un agente las examine. El hash de autenticación no se compara con un catálogo hecho con otro algoritmo.
- NIST SP 800-63B recomienda contrastar la contraseña propuesta con valores comunes o comprometidos al establecerla o cambiarla, sin imponer cambios periódicos sin razón.
- Pwned Passwords permite consulta por rango: se envían los cinco primeros caracteres de un SHA-1 y la coincidencia se decide en local. Admite relleno de respuestas y desaconseja consultar mientras se escribe. No se conserva una copia de ese SHA-1 para escaneos futuros.
- Resultados distintos: «coincidencia encontrada», «no encontrada en el conjunto consultado» y «comprobación no disponible». Ninguno es una garantía. Si cae el proveedor, la política está definida y probada: no se simula una comprobación positiva ni se bloquean todos los accesos.
- MFA, gestión de sesiones y recuperación de cuenta acompañan. La recuperación no puede ser una vía más débil hacia el legado.
- Alcance: la contraseña de acceso de nuestra app. No se amplía a recopilar claves de otras cuentas ni la contraseña maestra de Bitwarden, que sigue siendo complementario.

## 2.0: avisos de INCIBE

- INCIBE publica avisos para ciudadanía y avisos técnicos de INCIBE-CERT; se tratan como referencias diferenciadas, con autoría y enlace.
- Para el usuario: avisos relevantes para los servicios que haya indicado voluntariamente, con fecha y acción recomendada. Si no se conoce la versión de un programa, se indica «relevancia posible», nunca «su ordenador es vulnerable».
- Para el equipo técnico: relacionar avisos con el inventario de nuestra propia infraestructura. Antes de implementar el conector, verificar los canales oficiales disponibles; no inventar endpoints ni anunciar una integración oficial que no exista.
- Cada aviso conserva URL de origen, publicación, última consulta, vigencia revisada y estado. Un fallo de sincronización se muestra como tal; una copia antigua no se etiqueta como actualizada. Se desduplican y se notifican solo según las preferencias y la autorización del usuario.
- Clasificar un boletín por etiquetas no requiere IA. Si se usa para resumir, se conserva la fuente y se revisan los cambios con condiciones jurídicas o de seguridad importantes.

## 3.0: monitorización y procesos automáticos limitados

- Wazuh (o equivalente) recoge registros, aplica reglas, vigila la integridad de archivos y contrasta el inventario de software con vulnerabilidades conocidas. Sirve para operar nuestros sistemas; **no** es un comprobador de contraseñas filtradas. Se despliega en infraestructura propia autorizada, con el panel técnico separado de la aplicación de clientes. No se instala vigilancia en el ordenador del usuario como parte implícita de descargar la app.
- Los registros enviados a monitorización no contienen contraseñas, tokens, documentos ni mensajes privados; la vigilancia de integridad evita registrar diferencias que reproduzcan secretos. Se definen retención, acceso y alertas útiles, con pruebas de restauración y respuesta.
- Un hallazgo sobre una versión de software exige confirmar el alcance y la corrección. El inventario no sustituye revisar dependencias, configuración, control de acceso ni copias de seguridad.
- La prueba de demostración puede generar eventos benignos (intentos fallidos de autenticación, modificación de un archivo técnico de prueba) y comprobar que la alerta llega y se gestiona, sin atacar a terceros ni usar datos reales. Detectar una alerta no demuestra una filtración.

| Proceso | Trabajo permitido | Límite de acceso |
| --- | --- | --- |
| Actualización de fuentes | Consultar fuentes oficiales permitidas y detectar cambios. | Sin acceso al contenido del legado ni capacidad de publicar cambios jurídicos materiales sin revisión. |
| Preparación de avisos | Desduplicar, vincular fuentes y redactar un borrador. | No inventa afectación ni envía comunicaciones externas no autorizadas. |
| Vigilancia técnica | Clasificar eventos y abrir tareas internas de revisión. | Registros minimizados, acceso limitado; sin leer la bóveda de clientes. |
| Asistencia de trámites | Recuperar contenido revisado y explicar el siguiente paso. | No firma, paga, presenta, libera documentos ni modifica permisos. |
| Ayuda a la revisión de casos | Preparar para la persona revisora un resumen del caso (fechas, avisos enviados, respuestas, documentos aportados como prueba) y señalar lo que falta o no cuadra. | No aprueba ni rechaza, no ve el contenido del legado y no cambia el estado del caso: la decisión la toma y la firma una persona en la app, como en la demo. |

«Agente» significa un proceso de software con una tarea y permisos definidos; puede ser una tarea programada convencional. Las acciones sensibles se controlan con permisos reales y aprobaciones registradas, no solo con instrucciones al modelo. Una automatización no decide que una persona ha fallecido. Las páginas y boletines recuperados son datos no confiables; se registra qué fuente originó cada recomendación.

Monitorizar la exposición de un correo, si se plantea, es una función separada con verificación, información, autorización y proveedor adecuado: un correo en una filtración no prueba una intrusión en nuestra base de datos.

## Nombre

Se mantiene «Legado Digital» como provisional. Hay candidatos creativos, **ninguno con disponibilidad de marca o dominio confirmada**, y no se renombra sin que la persona responsable elija uno.

| Candidato | Qué evoca | Nota |
| --- | --- | --- |
| Vincuara | Vínculos, cuidado y continuidad. | Candidato preferido de la planificación: pronunciable y amplio. |
| Nexoguarda | Conexión y protección. | Más técnico; revisar denominaciones parecidas en seguridad. |

«Custoria» se descartó: existe una aplicación de inventario y bóveda con ese nombre. Un resultado de búsqueda no determina por sí solo un impedimento jurídico, pero sirve para no elegir a ciegas. Antes de un lanzamiento comercial hay que consultar la OEPM, marcas de la UE e internacionales aplicables, denominaciones similares, dominios y tiendas de aplicaciones. No se ha solicitado ningún registro.

El cambio de nombre se hace en `config/brand.json` y se regenera con `npm run design:logo && npm run web:build`.

## Fuentes

1. Ministerio de Justicia, certificado de últimas voluntades: <https://sede.mjusticia.gob.es/es/tramites/certificado-actos-ultima>
2. Punto de Acceso General, sucesiones y herencias: <https://administracion.gob.es/tu-espacio-europeo/derechos-obligaciones/ciudadanos/familia/sucesiones/info-general>
3. Django, gestión de contraseñas: <https://docs.djangoproject.com/en/5.2/topics/auth/passwords/>
4. NIST SP 800-63B, autenticadores: <https://pages.nist.gov/800-63-4/sp800-63b/authenticators/>
5. Have I Been Pwned, Pwned Passwords: <https://haveibeenpwned.com/API/v3>
6. Wazuh, recogida de registros: <https://documentation.wazuh.com/current/user-manual/capabilities/log-data-collection/how-it-works.html>
7. Wazuh, integridad de archivos: <https://documentation.wazuh.com/current/user-manual/capabilities/file-integrity/how-it-works.html>
8. Wazuh, detección de vulnerabilidades: <https://documentation.wazuh.com/current/user-manual/capabilities/vulnerability-detection/how-it-works.html>
9. INCIBE, avisos de ciudadanía: <https://www.incibe.es/ciudadania/avisos>
10. INCIBE-CERT, avisos: <https://www.incibe.es/incibe-cert/alerta-temprana/avisos>
11. OEPM, localizador de marcas: <https://consultas2.oepm.es/LocalizadorWeb/>
12. Ficha de Custoria Vault en App Store: <https://apps.apple.com/ca/app/custoria-vault/id6777615531>

Este documento define una evolución de producto. No es una certificación de seguridad, un dictamen de disponibilidad de marca ni una guía jurídica para un fallecimiento concreto.
