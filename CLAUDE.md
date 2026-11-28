# Legado Digital: reglas de trabajo

Producto de prueba (demo) con nombre **provisional**. Enlaza, no duplica: `SPEC.md` (qué se construye), `CHECKLIST.md` (mínimos y evidencias), `STATUS.md` (qué hay hecho y la siguiente acción), `SECURITY.md`, `ROADMAP.md` (2.0 y 3.0, no implementar). El prompt completo original está en `docs/Prompt_Claude_Code_Legado_Digital.md`.

Al empezar una sesión: lee `STATUS.md`, `CHECKLIST.md` y `SPEC.md`. Al terminar: actualiza `CHECKLIST.md` y `STATUS.md`.

## Comandos que funcionan hoy

```text
npm run web:build           # genera web/dist (falla si el logo no corresponde al nombre o si un hash no coincide)
npm run web:serve           # vista previa en http://127.0.0.1:4173
npm run web:test            # node --test "web/tests/*.test.mjs"  (20 pruebas)
npm run web:browser-check   # Chrome con Playwright; ver cabecera del script
npm run design:logo         # regenera SVG, PNG e ICO (en Windows: python design/make_logo.py y python design/make_icons.py; sin rsvg-convert usa Electron)
npm run design:contrast     # comprueba el contraste de la paleta
npm run check:huellas       # las huellas SHA-256 de las notas de versión y del USB coinciden con los archivos
npm run linux:paquetes      # desde Git Bash con Docker: .deb y AppImage probados, carpeta del USB y huellas
```

Backend (`cd backend`, con `.venv` activado y PostgreSQL en marcha; ver `backend/README.md`):

```text
python -m pip install --require-hashes --only-binary :all: -r requirements.lock
python manage.py migrate
python manage.py runserver 127.0.0.1:8000   # GET /api/v1/health/
python manage.py seed_demo                  # cuentas ficticias; contraseña en var/cuentas-demo.txt
python manage.py create_keys                # llavero de cifrado (una vez); copia de seguridad aparte
python manage.py run_scheduler              # planificador de comprobaciones y entregas (--loop 60 para repetir)
python manage.py demo_clock --advance-days 8   # reloj de la demo; solo con la variable DEMO_MODE=true
pytest                                      # 268 pruebas
python manage.py check
python manage.py backup_create / backup_restore RUTA [--comprobar]   # copia completa y restauración verificada (solo en instalación vacía)
python manage.py sync_incibe                # avisos de INCIBE desde sus RSS oficiales (o --from-file canal=ruta)
DJANGO_ENV=production DJANGO_SECRET_KEY=… DJANGO_ALLOWED_HOSTS=… python manage.py check --deploy   # solo W021; falla con DEMO_MODE
```

Todo el servidor con Docker (raíz; ver `README.md`):

```text
docker compose up -d --build --wait         # PostgreSQL, backend, planificador y buzón; API en 127.0.0.1:8000 (LEGADO_PORT)
docker compose exec backend python manage.py seed_demo
```

App (`cd desktop`; **pnpm 12, no npm**; ver `desktop/README.md`):

```text
pnpm install                # bloquea scripts de instalación y versiones de menos de 7 días (pnpm-workspace.yaml)
pnpm start                  # LEGADO_BACKEND_URL, por defecto http://127.0.0.1:8000
pnpm run typecheck
pnpm test                   # vitest, 124 pruebas
pnpm run test:e2e:pantallas # capturas y comprobaciones a 1366×768, 1920×1080, ventana estrecha y zoom 125/150/200 %
pnpm run test:e2e:arranque  # la app arranca y para sola el servidor local (Windows; puerto 8000 libre)
pnpm run test:e2e:bloqueo   # bloqueo manual, por inactividad (3 s en la prueba) y 5 contraseñas incorrectas
pnpm run test:e2e:real      # versión real (LEGADO_MODE=real): registro, código de recuperación, invitación por código
pnpm run test:e2e:accesibilidad   # axe-core en 59 pantallas, fuera de la vista
pnpm run test:e2e           # 31 comprobaciones en la ventana real, fuera de la vista; base de datos legado_e2e_ventana; en Linux sin pantalla: xvfb-run -a
pnpm run test:e2e:teclado   # 7: recorridos solo con teclado y accesibilidad básica; base de datos legado_e2e_teclado
pnpm run test:e2e:entrega   # 12 comprobaciones: D01-D03, avisos, revisión, entrega, nota, reinicio, aseguradora y exportación; base de datos legado_e2e
pnpm run dist:linux         # AppImage en release/
pnpm run dist:win           # instalador NSIS en release/ (solo en Windows; sin firmar)
node tests/e2e/packaged.e2e.mjs <AppImage o .exe>   # prueba del paquete; abre la app en pantalla: solo si la persona usuaria lo pide
```

Versión real y demo en Windows: «Iniciar Legado Digital.cmd» (`LEGADO_MODE=real`, base `legado_real`) e «Iniciar demo.cmd» (base `legado`), en la raíz del proyecto.

## Harness (`.claude/`)

- `settings.json`: niega leer o escribir `.env`, el llavero, `var/real` y `cuentas-demo.txt`, el `push --force` y cambiar la visibilidad del repositorio (es privado). Pregunta antes de cada `git push` o `gh release`.
- Hook tras editar (`hooks/comprobar-tras-editar.mjs`): `typecheck` si se toca `desktop/src`, sintaxis si se toca un `.py` y JSON válido en `config/brand.json` y `web/data`. Si falla, devuelve el error para corregirlo.
- `/verificar`: todas las pruebas en orden. Subagente `revisor`: revisa un cambio contra las reglas 5-8, 15 y 16.
- `/paquetes-linux` (o `npm run linux:paquetes`): paquetes de Linux con Docker, carpeta del USB y huellas. `npm run check:huellas` comprueba que las huellas SHA-256 de las notas de versión y del USB coinciden con los archivos.
- Skill `interfaz`: colores, iconos, jerarquía de botones y tono. Cárgala antes de tocar pantallas.
- Si un fallo se repite, se corrige aquí (regla, hook o prueba), no solo en el código.
- Todo esto solo se carga si Claude Code se abre en esta carpeta (`Documents\legado-digital`), y los hooks **al iniciar la sesión**: un cambio en `settings.json` se aplica en la sesión siguiente. Desde otra carpeta, o tras cambiar el hook, ejecuta el hook a mano (`echo '{"tool_input":{"file_path":"RUTA"}}' | node .claude/hooks/comprobar-tras-editar.mjs`) o `/verificar`.
- El hook solo se dispara con las herramientas de edición (Edit/Write), no con scripts de consola: edita el código con ellas.
- La revisión de pantallas (`pnpm run test:e2e:pantallas`) comprueba que el menú lateral quepa a 1366×768 y que «Bloquear ahora» y «Cerrar sesión» se vean a 1366×680.

## Reglas que se mantienen entre sesiones

1. Programa archivos reales y ejecútalos. Una función está completa cuando funciona en la interfaz, en el backend y al guardar datos.
2. Pila fija: React + TypeScript, Django + DRF, PostgreSQL, Electron. Web de presentación y descarga aparte; el legado se gestiona **solo en la app**.
3. Cuatro apartados exactos: «Mi legado», «Personas de confianza», «Documentos», «Actividad».
4. Completa primero M01-M22 de `CHECKLIST.md`; después D01-D03; después calidad. No sustituyas fases por maquetas.
5. Los permisos se comprueban en el backend, por objeto y con denegación por defecto. Ocultar botones no protege datos; prueba con solicitudes directas a la API.
6. La inactividad **nunca** entrega información. La aseguradora **nunca** ve contenido privado. Un destinatario no se aprueba a sí mismo.
7. Datos ficticios. Pagos, correos externos y verificación/entrega por fallecimiento son simulaciones rotuladas. Nada de cobros ni mensajes reales.
8. Cifrado **en el servidor**: no lo describas como extremo a extremo ni como imposibilidad de acceso. Claves fuera del repositorio, de PostgreSQL y de los archivos cifrados.
9. Cada botón hace lo que dice. Una descarga activa entrega un instalador real con su SHA-256.
10. No marques `verificado` lo que no hayas ejecutado. Un script de empaquetado o un CI escrito no equivalen a un instalador generado ni probado. Registra los bloqueos reales.
11. Cuando una función pase a `verificado`, actualiza su `status` en `web/data/features.json` y regenera la web. No anuncies funciones no implementadas.
12. La marca es provisional: cambia el nombre solo en `config/brand.json` y solo si la persona responsable elige uno. No afirmes disponibilidad de marca o dominio. No copies textos, logos ni diseños de competidores, ni los nombres en contenido promocional.
13. Wazuh, la búsqueda de correos en filtraciones, cualquier base propia de filtraciones y los agentes son `ROADMAP.md`: no se implementan. **Comprobación de contraseñas expuestas sí** (decisión de la persona responsable, 28-11-2026), solo así: primero contra una lista local de contraseñas comunes (sin conexión) y, únicamente si la persona pulsa «Comprobar», contra Pwned Passwords por rango (k-anonimato: SHA-1 calculado en el equipo, se envían solo los 5 primeros caracteres, HTTPS y `Add-Padding: true`); nunca se envía la contraseña ni su hash completo, desactivado por defecto, sin cambiar contraseñas automáticamente y con resultados honestos («sin coincidencias» no garantiza nada). **MFA sí** (decisión de la persona responsable, 28-11-2026), solo con un método estándar y probado (TOTP, RFC 6238), sin criptografía propia; si una parte no se puede hacer con garantías de seguridad, no se hace. Por decisión de la persona responsable (25-11-2026), la fase final incluye **el asistente de orientación con respuestas preparadas** (sin IA, contenido oficial con enlaces y fecha de comprobación) y **los avisos públicos de INCIBE** (solo los canales RSS oficiales verificados). Ver SPEC §11 quater.
14. En `desktop/` las dependencias se gestionan con pnpm (no npm): versiones exactas, sin desactivar `minimumReleaseAge` y sin aprobar scripts de instalación sin revisarlos.
15. Sin secretos en el repositorio ni en registros. `.env` es configuración técnica, no una forma de entregar credenciales.
16. Textos en español natural, sin lenguaje alarmista ni promesas absolutas de seguridad o validez jurídica.
