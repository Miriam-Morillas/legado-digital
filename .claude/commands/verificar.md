---
description: Ejecuta las comprobaciones del proyecto en orden y resume el resultado (sin abrir ventanas)
---

Ejecuta estas comprobaciones **de una en una** (dos `pytest` a la vez chocan en la base de pruebas) y para en la primera que falle:

1. `node .claude/hooks/revisar-al-terminar.mjs --todo` (reglas de autenticación en todo el repositorio) y `npm run web:test`
2. En `backend/` con su `.venv`: `python manage.py check` y `pytest`
3. En `desktop/` (pnpm, no npm): `pnpm run typecheck` y `pnpm test`
4. Solo si se pide «$ARGUMENTS» con `e2e`: `pnpm run test:e2e` en segundo plano (`LEGADO_E2E_BACKGROUND`, sin robar el foco).

Al terminar, da una tabla con cada comprobación, el número de pruebas y «pasa» o «falla». Si algo falla, muestra el error y explica la causa. No marques nada como `verificado` en `CHECKLIST.md` sin haberlo ejecutado (regla 10).
