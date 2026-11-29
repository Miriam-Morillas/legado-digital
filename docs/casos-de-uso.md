# Casos de uso de Legado Digital

Formato de clase: número y nombre, actor, objetivo (el estado final cuando sale bien) y excepciones (cuándo no se puede). Cada caso enlaza con su endpoint en `SPEC.md` §13 y, cuando existe, con su fila de `CHECKLIST.md`.

Actores:

- **Visitante:** persona sin sesión.
- **Titular:** prepara su legado.
- **Persona de confianza:** contacto invitado por un titular.
- **Destinatario:** persona de confianza con una entrega autorizada.
- **Revisora:** persona con rol de revisión (en la demo, cuenta ficticia).
- **Aseguradora:** representante de una aseguradora.
- **Sistema:** el planificador, sin cuenta.

## A. Acceso y cuenta

**[1 - Crear una cuenta]**
- Actor: Visitante.
- Objetivo: se ha creado una cuenta de titular con sesión iniciada y se ha mostrado una sola vez su código de recuperación.
- Excepciones:
  - El correo ya tiene una cuenta (decisión: se dice «Ya hay una cuenta con este correo»; ver SPEC §13.4).
  - La contraseña tiene menos de 12 caracteres o es demasiado común.
  - Los datos no son válidos.
  - Demasiados intentos seguidos.

**[2 - Iniciar sesión]**
- Actor: Titular, persona de confianza, revisora o aseguradora.
- Objetivo: se ha creado una sesión nueva y la anterior del mismo equipo ha dejado de valer.
- Excepciones:
  - Correo o contraseña incorrectos (mismo mensaje y mismo tiempo, exista o no la cuenta).
  - La cuenta tiene verificación en dos pasos: hace falta el código (caso 3).
  - Demasiados intentos seguidos.

**[3 - Completar la verificación en dos pasos]**
- Actor: cualquier cuenta con MFA.
- Objetivo: se ha iniciado la sesión tras comprobar el código TOTP o un código de respaldo.
- Excepciones:
  - El código no es correcto o ya se ha usado.
  - La verificación ha caducado (más de 5 minutos).
  - La cuenta está bloqueada un rato por códigos incorrectos.

**[4 - Cerrar sesión]**
- Actor: cualquier cuenta con sesión.
- Objetivo: la sesión se ha borrado en el servidor y en el equipo.
- Excepciones:
  - El servidor no responde: se borra en el equipo y se avisa de que caducará sola.

**[5 - Cerrar todas las sesiones]**
- Actor: cualquier cuenta con sesión.
- Objetivo: se han borrado todas las sesiones de la cuenta.
- Excepciones: ninguna.

**[6 - Cambiar la contraseña]**
- Actor: cualquier cuenta con sesión.
- Objetivo: la contraseña ha cambiado y se han cerrado las demás sesiones.
- Excepciones:
  - La contraseña actual no es correcta.
  - La nueva no cumple la política.

**[7 - Recuperar la cuenta con el código de recuperación]**
- Actor: Visitante (titular que olvidó la contraseña).
- Objetivo: la contraseña ha cambiado, se han cerrado todas las sesiones y se ha mostrado un código de recuperación nuevo.
- Excepciones:
  - El correo o el código no son correctos (mismo mensaje).
  - La contraseña nueva no cumple la política.
  - Demasiados intentos.

**[8 - Activar la verificación en dos pasos]**
- Actor: cualquier cuenta con sesión.
- Objetivo: la MFA está activa, se han mostrado una sola vez los códigos de respaldo y se han cerrado las demás sesiones.
- Excepciones:
  - La contraseña no es correcta.
  - El primer código no coincide.
  - Ya estaba activada.

**[9 - Desactivar la verificación o renovar los códigos de respaldo]**
- Actor: cualquier cuenta con MFA.
- Objetivo: se ha desactivado la MFA o se han generado códigos nuevos (los anteriores dejan de valer).
- Excepciones:
  - La contraseña o el código no son correctos.
  - La cuenta está bloqueada un rato.

**[10 - Pedir la recuperación asistida (solo demo)]**
- Actor: Visitante que conoce la contraseña y ha perdido el móvil y los códigos.
- Objetivo: hay una solicitud pendiente con fecha de decisión y se ha avisado al correo de la cuenta.
- Excepciones:
  - No está disponible en la versión real.
  - Ya se pidió otra hace menos de 24 horas.
  - La verificación ha caducado.

**[11 - Decidir una recuperación asistida (solo demo)]**
- Actor: Revisora.
- Objetivo: la solicitud se ha aprobado (MFA desactivada y sesiones cerradas) o rechazado, con evidencia ficticia rotulada.
- Excepciones:
  - No ha terminado la espera.
  - Es su propia solicitud.
  - La cuenta cambió su contraseña o su MFA desde la solicitud (queda anulada).
  - Ya está resuelta.

**[12 - Revisar una contraseña]**
- Actor: cualquier persona en la app.
- Objetivo: se ha mostrado si la contraseña es muy común (lista local) y, solo si lo ha pedido, si aparece en filtraciones conocidas, con fecha y fuente.
- Excepciones:
  - Sin conexión: «No se ha podido comprobar».

**[37 - Verificar el correo]**
- Actor: cualquier cuenta con sesión iniciada (en la demo).
- Objetivo: se ha comprobado que el correo es de quien tiene la cuenta, con un código de un solo uso enviado a ese correo, y queda la fecha de verificación.
- Excepciones:
  - El código no es correcto, ya se ha usado o ha caducado (24 horas).
  - Cinco códigos incorrectos seguidos anulan el código: hay que pedir otro.
  - El correo ya está verificado.
  - La versión real no envía correos: se dice que no puede verificar la dirección (la cuenta funciona igual).
  - Demasiados intentos seguidos.

## B. Mi legado

**[13 - Añadir un elemento al inventario]**
- Actor: Titular.
- Objetivo: el elemento (cuenta, servicio o bien digital) está guardado con su acción prevista e instrucciones.
- Excepciones:
  - Falta el nombre o un dato no es válido.

**[14 - Buscar y filtrar el inventario]**
- Actor: Titular.
- Objetivo: se muestran los elementos que coinciden con el texto, la categoría o la acción.
- Excepciones:
  - No hay coincidencias: se ofrece quitar los filtros.

**[15 - Editar o eliminar un elemento]**
- Actor: Titular.
- Objetivo: el elemento ha cambiado o ya no existe.
- Excepciones:
  - El elemento no existe o es de otra cuenta (404).

**[16 - Preparar un paquete para una persona]**
- Actor: Titular.
- Objetivo: hay un paquete con mensaje, destinatario y la selección explícita de elementos y documentos (y, si quiere, una nota de un solo uso).
- Excepciones:
  - El destinatario no puede recibir paquetes.
  - Un elemento o documento no es suyo.

**[17 - Ver lo que recibiría una persona (ensayo)]**
- Actor: Titular.
- Objetivo: se ha mostrado exactamente lo que vería esa persona, sin entregar nada.
- Excepciones:
  - La persona no es suya.

**[18 - Revisar la preparación]**
- Actor: Titular.
- Objetivo: se listan los asuntos pendientes (elementos sin instrucciones, revisiones antiguas, paquetes sin destinatario, destinatarios sin aceptar).
- Excepciones: ninguna.

## C. Personas de confianza

**[19 - Añadir una persona de confianza]**
- Actor: Titular.
- Objetivo: la persona está guardada, sin invitar.
- Excepciones:
  - Correo no válido.
  - Ya existe esa persona.

**[20 - Invitar a una persona]**
- Actor: Titular.
- Objetivo: se ha generado un código de invitación para pasárselo (en la demo, también al buzón de desarrollo).
- Excepciones:
  - La persona ya ha aceptado.
  - Demasiadas invitaciones.

**[21 - Aceptar o rechazar una invitación]**
- Actor: Persona de confianza.
- Objetivo: el vínculo ha quedado aceptado o rechazado. Aceptar no da acceso a nada.
- Excepciones:
  - El código no es válido o ya se usó.
  - La invitación no es para su correo.

**[22 - Revocar o eliminar una persona]**
- Actor: Titular.
- Objetivo: el vínculo se ha deshecho o la persona ya no existe.
- Excepciones:
  - Tiene una entrega activa: hay que revocarla antes.

## D. Documentos

**[23 - Subir un documento]**
- Actor: Titular.
- Objetivo: el documento está guardado cifrado en el servidor.
- Excepciones:
  - Tipo no permitido o contenido que no coincide con la extensión.
  - Demasiado grande.

**[24 - Descargar, renombrar o eliminar un documento]**
- Actor: Titular.
- Objetivo: se ha descargado el original, ha cambiado el título o ya no existe.
- Excepciones:
  - No es suyo (404).
  - Está en una entrega activa (no se puede borrar).
  - Falla la comprobación de integridad: no se entrega contenido parcial.

## E. Actividad y entrega

**[25 - Confirmar que estoy bien]**
- Actor: Titular.
- Objetivo: se ha registrado la confirmación y se ha cerrado cualquier aviso abierto.
- Excepciones: ninguna.

**[26 - Enviar avisos por inactividad]**
- Actor: Sistema.
- Objetivo: se han enviado recordatorio y avisos (simulados) y, al final, se ha abierto un caso de revisión. Nunca se entrega nada por la inactividad.
- Excepciones:
  - El titular confirma antes: el caso se cierra.

**[27 - Revisar un caso]**
- Actor: Revisora.
- Objetivo: el caso se ha aprobado (entrega de prueba programada) o rechazado, con evidencia ficticia rotulada.
- Excepciones:
  - Es titular o destinataria del caso.
  - Evidencia demasiado corta.
  - El caso ya está resuelto.

**[28 - Entregar los paquetes aprobados]**
- Actor: Sistema.
- Objetivo: cada destinatario tiene su paquete fijo (versiones inmutables) tras la espera de la demo.
- Excepciones:
  - El titular confirma durante la espera: la entrega no ocurre.

**[29 - Abrir un paquete recibido]**
- Actor: Destinatario.
- Objetivo: ha visto su paquete tras escribir el código de entrega, y ha podido descargar sus documentos y la nota de un solo uso (una vez).
- Excepciones:
  - El código no es correcto.
  - La nota ya se abrió o caducó.
  - El paquete es de otra persona (404).

**[30 - Consultar el historial]**
- Actor: Titular (o cualquier cuenta, para lo suyo).
- Objetivo: se muestran los 100 movimientos más recientes, sin contenido.
- Excepciones: ninguna.

## F. Servicio, orientación y avisos

**[31 - Activar el servicio con una póliza]**
- Actor: Titular.
- Objetivo: el servicio está activo con la referencia de su aseguradora.
- Excepciones:
  - El código no existe o ya se usó.

**[32 - Consultar las pólizas de su organización]**
- Actor: Aseguradora.
- Objetivo: se listan referencia y estado de los servicios de su organización, sin contenido privado.
- Excepciones:
  - Pide datos de otra organización o de un legado (403/404).

**[33 - Exportar mis datos]**
- Actor: Titular.
- Objetivo: se ha guardado un ZIP con todos sus datos, documentos e historial completo (sin la nota de un solo uso).
- Excepciones:
  - Falta una clave: no se entrega un ZIP parcial.

**[34 - Pedir orientación]**
- Actor: cualquier cuenta.
- Objetivo: se ha mostrado el siguiente paso con su enlace oficial y fecha de comprobación, y se ha podido guardar en su lista de trámites.
- Excepciones: ninguna.

**[35 - Consultar y actualizar los avisos de INCIBE]**
- Actor: cualquier cuenta.
- Objetivo: se muestran los avisos oficiales guardados; al pulsar «Actualizar», se leen los canales RSS.
- Excepciones:
  - El canal no responde: se muestra el fallo y se conservan los anteriores.

**[36 - Hacer y restaurar una copia de seguridad]**
- Actor: Titular (en su equipo, con los lanzadores).
- Objetivo: hay una copia verificada, o se ha restaurado en una instalación vacía.
- Excepciones:
  - La instalación no está vacía.
  - Falla la comprobación de integridad: se deshace todo.
