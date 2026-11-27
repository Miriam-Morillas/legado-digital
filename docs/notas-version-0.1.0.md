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
| `legado-digital-0.1.0-win-x64.exe` | Windows 10/11, 64 bits | `0e429d130c7903cd6be1243a26d2a17efddb9779783166fe9b83038cd1ad24f3` |
| `legado-digital-0.1.0-linux-amd64.deb` | Ubuntu/Lubuntu 22.04 o posterior (recomendado en Linux) | `b8f8d8a3696dfc03529900689fe38f9769544bc973f9b0839ac645876c43cde1` |
| `legado-digital-0.1.0-linux-x86_64.AppImage` | Otras distribuciones de 64 bits | `99644d5bde3975b74f2c74462da7792ea75f95db10ae5655009fe03417cca268` |

Los instaladores **no están firmados**. En Windows, SmartScreen pide «Más información» → «Ejecutar de todas formas». Comprueba el SHA-256 antes de instalar.

La app necesita un servidor de Legado Digital. Para la demo, se arranca con `docker compose up -d --build --wait` (ver `README.md`).

## Límites conocidos

Consulta `SECURITY.md` y `STATUS.md`. No se ha hecho auditoría ni prueba de intrusión.
