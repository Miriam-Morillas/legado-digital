#!/bin/bash
# Paquetes de Linux con Docker (Debian 12): construye, prueba (packaged.e2e 4/4 en cada uno, .deb instalado y
# desinstalado) y deja los dos paquetes en desktop/release/. Después: scripts/linux/preparar-usb.sh.
# Uso, con Docker en marcha: desde Git Bash (en Windows, no el bash de WSL) o Linux: bash scripts/linux/construir.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
case "$ROOT" in /mnt/*) echo "Ejecútalo desde Git Bash, no desde WSL (Docker Desktop monta rutas de Windows)."; exit 1;; esac
OUT="$ROOT/desktop/release/linux-construccion"
mkdir -p "$OUT"; rm -f "$OUT"/*.deb "$OUT"/*.AppImage
MSYS_NO_PATHCONV=1 docker run --rm --security-opt seccomp=unconfined   -v "$ROOT:/src:ro" -v "$OUT:/out" -v "$ROOT/scripts/linux/construir-en-contenedor.sh:/build.sh:ro"   node:24-bookworm bash /build.sh > "$OUT/registro.log" 2>&1 || { tail -40 "$OUT/registro.log"; exit 1; }
grep -E "^ok|^FALLO|[0-9a-f]{64}|desinstalado" "$OUT/registro.log"
if grep -q "^FALLO" "$OUT/registro.log"; then echo "Hay pruebas fallidas: no se copian los paquetes."; exit 1; fi
cp "$OUT"/*.deb "$OUT"/*.AppImage "$ROOT/desktop/release/"
echo "Paquetes copiados a desktop/release/."
