# Artefactos de descarga

Aquí se colocan los instaladores reales generados por el empaquetado (por ejemplo, el `.exe` de Windows y el `.AppImage` de Linux). La carpeta está vacía porque **todavía no se ha generado ningún instalador**.

Para activar una descarga en la web:

1. Copia el archivo aquí.
2. Calcula su huella y su tamaño: `sha256sum archivo` (Linux) o `Get-FileHash .\archivo -Algorithm SHA256` (PowerShell).
3. En `web/data/releases.json` cambia la entrada a `"status": "available"` y rellena `version`, `file`, `sha256` y `size`.
4. Ejecuta `node web/build.mjs`. Si el archivo no existe o el hash o el tamaño no coinciden, el generador falla en lugar de publicar un enlace roto.

No renombres archivos de ejemplo ni inventes versiones: un enlace activo debe entregar un instalador real.
