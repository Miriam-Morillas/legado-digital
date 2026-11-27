#!/bin/bash
# Copia a desktop/release/para-lubuntu los paquetes recién construidos, el servidor (sin datos ni secretos) y
# las huellas SHA256SUMS. La guía LEEME-LUBUNTU.txt ya está en esa carpeta y no se toca.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
U="$ROOT/desktop/release/para-lubuntu"
mkdir -p "$U"
cp "$ROOT/desktop/release/legado-digital-0.1.0-linux-amd64.deb" "$ROOT/desktop/release/legado-digital-0.1.0-linux-x86_64.AppImage" "$U/"
rm -rf "$U/servidor"; mkdir -p "$U/servidor/backend"
cp "$ROOT/compose.yaml" "$U/servidor/"
# Sin entorno virtual, datos, cachés, lanzadores de Windows ni nada que pueda contener secretos o datos
(cd "$ROOT/backend" && tar --exclude=.venv --exclude=var --exclude=__pycache__ --exclude=.pytest_cache --exclude='*.cmd' \
  --exclude='.env' --exclude='.env.*' --exclude='*.pem' --exclude='*.key' --exclude='*.sqlite3' --exclude='*.log' -cf - .) \
  | (cd "$U/servidor/backend" && tar -xf -)
# .env.example es una plantilla sin valores reales: se mantiene
[ -f "$ROOT/backend/.env.example" ] && cp "$ROOT/backend/.env.example" "$U/servidor/backend/"
(cd "$U" && sha256sum legado-digital-0.1.0-linux-amd64.deb legado-digital-0.1.0-linux-x86_64.AppImage > SHA256SUMS.txt && cat SHA256SUMS.txt)
sospechosos=$(find "$U/servidor" \( -name ".env" -o -name ".env.*" ! -name ".env.example" -o -name "*.key" -o -name "*.pem" \
  -o -name "*.sqlite3" -o -name "cuentas-demo*" -o -path "*/var/*" \) -print)
if [ -n "$sospechosos" ]; then echo "Archivos sensibles en servidor/, revisa antes de usar el USB:"; echo "$sospechosos"; exit 1; fi
du -sh "$U"
