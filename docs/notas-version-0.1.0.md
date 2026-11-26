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
| `legado-digital-0.1.0-win-x64.exe` | Windows 10/11, 64 bits | `ac0af335577c476c3022b8840ab6b4a58bbf291317f15161ef9a9e4f9d19b83d` |
| `legado-digital-0.1.0-linux-amd64.deb` | Ubuntu/Lubuntu 22.04 o posterior (recomendado en Linux) | `8d3a51989dd8130952386db19a52621586a01ae05c65e4b29a12093d78f4bd42` |
| `legado-digital-0.1.0-linux-x86_64.AppImage` | Otras distribuciones de 64 bits | `e95919e5c0ec9d512ed19e7fe4e7c971d3a7ff014d95daad908b5b242b057917` |

Los instaladores **no están firmados**. En Windows, SmartScreen pide «Más información» → «Ejecutar de todas formas». Comprueba el SHA-256 antes de instalar.

La app necesita un servidor de Legado Digital. Para la demo, se arranca con `docker compose up -d --build --wait` (ver `README.md`).

## Límites conocidos

Consulta `SECURITY.md` y `STATUS.md`. No se ha hecho auditoría ni prueba de intrusión.
