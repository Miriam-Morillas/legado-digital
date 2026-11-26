# Legado Digital 0.1.0 (demo)

Primera versión de demostración. **Nombre provisional y datos ficticios:** no es un servicio contratable, no sustituye un testamento y no envía correos ni cobra nada. Los pagos, los correos y la verificación de fallecimiento son simulaciones rotuladas.

## Qué incluye

- **Mi legado:** inventario de cuentas, bienes digitales e instrucciones, y paquetes por destinatario con mensaje y selección explícita.
- **Personas de confianza:** invitación por código, sin acceso al legado hasta una entrega aprobada.
- **Documentos:** cifrados en el servidor (AES-256-GCM, con una clave por documento y el llavero aparte). No es cifrado de extremo a extremo.
- **Actividad:** «Estoy bien», avisos, revisión por una persona (nunca automática) y entrega de prueba con código de un solo uso. La inactividad, por sí sola, nunca entrega nada.
- **Nota de un solo uso:** se abre una vez y se borra a las 24 horas, con aviso previo. Útil para indicar, por ejemplo, el acceso de emergencia a un gestor de contraseñas.
- **Además:** ensayo privado («lo que recibiría»), revisión de preparación y guía portable en HTML. También exportación ZIP de los datos propios.

## Descargas

| Archivo | Sistema | SHA-256 |
| --- | --- | --- |
| `legado-digital-0.1.0-win-x64.exe` | Windows 10/11, 64 bits | `aa10928134f48fe68bb4787a8411918c7d46058b3231e795c1349b0863787722` |
| `legado-digital-0.1.0-linux-amd64.deb` | Ubuntu/Lubuntu 22.04 o posterior (recomendado en Linux) | `d0be4cd471cb3b1a6f58298ca3fd9d9235c1f70c2446cb57cda1070a75e47933` |
| `legado-digital-0.1.0-linux-x86_64.AppImage` | Otras distribuciones de 64 bits | `1a40e6c7abfb78001dfa2eeb2e83959daee2b8b461f5060691cf0029a80a6ab7` |

Los instaladores **no están firmados**. En Windows, SmartScreen pide «Más información» → «Ejecutar de todas formas». Comprueba el SHA-256 antes de instalar.

La app necesita un servidor de Legado Digital. Para la demo, se arranca con `docker compose up -d --build --wait` (ver `README.md`).

## Límites conocidos

Consulta `SECURITY.md` y `STATUS.md`. No se ha hecho auditoría ni prueba de intrusión.
