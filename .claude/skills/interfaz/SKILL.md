---
name: interfaz
description: Convenciones visuales y de interacción de la app de escritorio de Legado Digital. Úsala antes de cambiar pantallas, estilos, botones o textos de desktop/src/renderer.
---

# Interfaz de Legado Digital

La app trata un tema delicado (qué pasa con lo digital de alguien cuando falta). El tono es **sereno, cálido y ordenado**. No es fúnebre ni infantil.

## Identidad
- **Colores:** solo los tokens `--c-*` de `config/brand.json`; el plugin de `vite.config.ts` los convierte en variables CSS. No escribas colores sueltos en el código.
  - Azul: acción y progreso.
  - Terracota: calidez y acciones que no se deshacen.
  - Crema y superficie: fondos.
- **Motivos:** diario con cierre, sobre, llave, corazón y personas. Nada de velas, cruces, lazos negros ni emojis.
- **Icono de la app:** no se toca. Está decidido.
- **Ilustraciones:** SVG en línea con los colores de la marca (`Journal` en `GuideCard.tsx`). Son decorativas (`aria-hidden`) y no cargan nada externo.

## Sistema visual «cuaderno personal de legado» (28-11-2026)
- **Fuentes incluidas** (`@fontsource`, OFL): Fraunces para títulos con carácter (h1, saludo, titular de bienvenida, nombre en la cabecera) e Inter para el resto. No dependas de fuentes del sistema.
- **Firma visual: la línea del cuaderno.** Una línea fina vertical une hitos: el recorrido del plan, el historial de «Actividad» y el margen de la bienvenida. Úsala para secuencias; no la conviertas en decoración suelta.
- **Escala:** h1 30–36 px, secciones 22 px, texto 16 px, metadatos 14 px; controles de 42 px; sombras `--shadow-1`/`--shadow-2`; transiciones con `--ease` (≈180 ms) y siempre con `prefers-reduced-motion`.
- **Selector segmentado** (`.segmented`) para elegir entre dos o tres modos (acceso/registro, pestañas de sección).
- **Bienvenida:** dos zonas (escena a la izquierda, acceso a la derecha); en ventana estrecha, el acceso va primero. A 1366×768 el formulario debe verse entero sin desplazar.
- **Interacción:** nada avanza solo; lo desplegable usa `aria-expanded` + `aria-controls`; lo seleccionable, `aria-pressed`; los cambios se anuncian con `aria-live` cuando aportan.
- **Devolver el foco** (al cerrar un formulario o una confirmación): siempre con `focusWhenReady(ref)` de `ui.tsx`, nunca con `setTimeout(…, 0)`, que llegaba antes de que el botón se reactivara y dejaba el foco en `<body>` (lo detectó `test:e2e:teclado`).
- **Nombres accesibles únicos:** un botón no debe repetir el nombre de un apartado del menú (los lectores y las pruebas se confunden). Si hace falta contexto, añade un prefijo oculto (`.sr-only`) dentro del botón, nunca un `aria-label` que no contenga el texto visible (axe: label-content-name-mismatch).

## Iconos
- Están en `icons.tsx`: trazo de 1,7 px y `currentColor`.
- Si falta uno, se dibuja allí, con el mismo estilo. No se instalan librerías de iconos.
- **Siempre junto a un texto visible.** Un icono nunca es la única etiqueta.
- Cada apartado usa el mismo icono en el menú y en su título (`.title-icon`).

## Jerarquía de botones
| Clase | Uso |
|---|---|
| `btn` | La acción principal de la pantalla. Una por zona. |
| `btn--secondary` | Otras acciones. |
| `btn--link` | Acciones discretas, por ejemplo en los pasos ya hechos del plan. |
| `btn--danger-quiet` | Abre la confirmación de algo que no se deshace: eliminar o revocar. |
| `btn--danger` | Solo el botón que confirma ese algo, dentro de la confirmación. |

Las acciones principales de cada apartado llevan su icono temático.

## Textos
- Español natural. Lenguaje inclusivo sin desdoblar: «Es mi primera vez», no «Soy nuevo».
- Sin alarmismo ni promesas absolutas de seguridad o validez jurídica. El cifrado es en el servidor; no lo llames de extremo a extremo.
- Las simulaciones (pagos, correos, entrega) van rotuladas. Pie de la ventana en modo demo: «Versión de demostración con datos ficticios…». El encabezado no lleva etiqueta «Demo».

## Comprobar antes de dar algo por terminado
Ejecuta desde `desktop/`, todo sin abrir ventanas:
1. `pnpm run typecheck` y `pnpm test`
2. `pnpm run test:e2e`: plan, nombres de botones y encabezado sin «Demo».
3. `pnpm run test:e2e:pantallas`: 1366×768, 1366×680, 1920×1080, ventana estrecha y zoom del 125 al 200 %. Revisa además las capturas de `tests/e2e/output/pantallas`.
4. `pnpm run test:e2e:accesibilidad`: debe dar 0 incumplimientos de axe, contraste incluido.
5. Si cambias un nombre de botón, busca en `tests/e2e/*.mjs` dónde se usa y actualízalo. Los apartados del menú se pulsan con `exact: true`.
6. Si añades una operación al puente (`preload.ts`), declárala en la lista de `window.e2e.mjs`: la prueba falla a propósito si aparece una operación sin declarar.
