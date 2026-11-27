---
description: Rehace con Docker el .deb y el AppImage, prepara la carpeta del USB y comprueba las huellas
---

1. Comprueba que Docker Desktop está en marcha (`docker info`). Si no lo está, arráncalo y espera a que responda.
2. Ejecuta en segundo plano `npm run linux:paquetes`. Tarda unos 15 minutos y:
   - construye en Debian 12;
   - prueba cada paquete con usuario normal y sandbox (4 de 4);
   - instala y desinstala el `.deb`;
   - copia los paquetes a `desktop/release/` y a `para-lubuntu/`;
   - comprueba las huellas.
3. Si alguna prueba sale `FALLO`, no copies nada. Muestra el error de `desktop/release/linux-construccion/registro.log`.
4. Si todo sale bien:
   - anota las huellas nuevas en `docs/notas-version-0.1.0.md`, en CHECKLIST M04 y en `STATUS.md`;
   - vuelve a ejecutar `npm run check:huellas`;
   - haz el commit. Para el push, pide confirmación: el repositorio es privado y debe seguir así.
5. Apaga Docker Desktop al terminar.
