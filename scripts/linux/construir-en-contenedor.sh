#!/bin/bash
# Construye y prueba el .deb y el AppImage en Debian 12 (contenedor). Se ejecuta como root para preparar
# el sistema; la construcción y la prueba de la app corren como el usuario normal «node» (uid 1000, con sandbox).
# No se lanza a mano: lo usa scripts/linux/construir.sh, que monta el proyecto en /src (solo lectura) y /out.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
echo "== paquetes del sistema"
apt-get update -qq
apt-get install -y -qq --no-install-recommends python3 python3-venv postgresql xvfb xauth \
  libnss3 libgtk-3-0 libasound2 libgbm1 libxss1 libxtst6 libatk-bridge2.0-0 libdrm2 libsecret-1-0 \
  ca-certificates rsync >/dev/null
cat /etc/os-release | grep PRETTY

echo "== copia del proyecto (sin node_modules, .venv, var ni release)"
mkdir -p /work
rsync -a --exclude node_modules --exclude .venv --exclude var --exclude release --exclude dist \
  --exclude out --exclude 'web/downloads' --exclude 'tests/e2e/output' /src/ /work/
chown -R node:node /work

echo "== PostgreSQL"
service postgresql start >/dev/null
su postgres -c "psql -qc \"CREATE ROLE legado LOGIN PASSWORD 'legado' CREATEDB\""
su postgres -c "psql -qc 'CREATE DATABASE legado OWNER legado'"

echo "== backend"
su node -c "cd /work/backend && python3 -m venv .venv && .venv/bin/python -m pip install -q --require-hashes --only-binary :all: -r requirements.lock"
su node -c "cd /work/backend && .venv/bin/python manage.py migrate --noinput -v0"

echo "== construcción del AppImage (usuario node)"
npm install -g --silent pnpm@12.21.0
# Cada paso detiene la construcción si falla (sin tuberías que oculten el código de salida de las pruebas).
su node -c "set -e; cd /work/desktop; pnpm --version; pnpm install --frozen-lockfile --reporter=silent; pnpm run typecheck; pnpm test > /out/vitest.log 2>&1 || { tail -40 /out/vitest.log; exit 1; }; grep -E 'Tests ' /out/vitest.log; pnpm run dist:linux > /out/dist-linux.log 2>&1 || { grep -iE 'error|⨯|fpm|need|cannot|missing' /out/dist-linux.log | head -30; exit 1; }"

APP=$(ls /work/desktop/release/*.AppImage)
cp /work/desktop/release/*.AppImage /work/desktop/release/*.deb /out/
echo "== artefacto"
ls -l "$APP"
sha256sum "$APP"
unsquash=$(su node -c "cd /tmp && rm -rf squashfs-root && '$APP' --appimage-extract >/dev/null && ls squashfs-root/resources")
echo "resources/: $unsquash"

echo "== prueba del paquete como usuario normal (uid $(id -u node)), con sandbox"
su node -c "cd /work/desktop && E2E_SCREENSHOTS=/out/linux-capturas xvfb-run -a node tests/e2e/packaged.e2e.mjs '$APP'"

echo "== paquete .deb: instalar con apt y probar"
DEB=$(ls /work/desktop/release/*.deb)
ls -l "$DEB"; sha256sum "$DEB"
apt-get install -y -qq "$DEB" >/dev/null
ls -l "/opt/Legado Digital/chrome-sandbox" | cut -c1-10
ls /usr/share/applications | grep -i legado
ls /etc/apparmor.d 2>/dev/null | grep -i legado || echo "(sin AppArmor en este contenedor: el perfil solo se instala si el sistema lo usa)"
su node -c "cd /work/desktop && E2E_SCREENSHOTS=/out/linux-capturas-deb xvfb-run -a node tests/e2e/packaged.e2e.mjs '/opt/Legado Digital/legado-digital-desktop'"
apt-get remove -y -qq legado-digital-desktop >/dev/null && echo "desinstalado: $(ls '/opt/Legado Digital' 2>/dev/null | wc -l) archivos restantes"

cp "$APP" "$DEB" /out/
echo "== hecho"
