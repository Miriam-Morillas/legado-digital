# Identidad visual

Todo sale de `../config/brand.json` (nombre y paleta). Los archivos generados se conservan en el repositorio.

| Archivo | Uso |
| --- | --- |
| `logo/symbol-color.svg` | Símbolo a color. |
| `logo/symbol.svg` | Símbolo en una sola tinta (`currentColor`; el atributo `color` fija el tono por defecto). |
| `logo/symbol-simple.svg` | Versión de trazos gruesos para 16-24 px. |
| `logo/logo-horizontal.svg` | Símbolo y nombre, a color. El nombre está convertido a trazados, sin depender de fuentes. |
| `logo/logo-horizontal-mono.svg` | Símbolo y nombre en una sola tinta. |
| `icons/favicon.svg`, `icons/favicon.ico` | Pestaña del navegador (símbolo simplificado). |
| `icons/app-icon.svg`, `icons/app-icon-small.svg` | Icono de la app; la variante pequeña se usa hasta 32 px. |
| `icons/icon.ico` | Windows: 16, 24, 32, 48, 64, 128 y 256 px. |
| `icons/icon.png`, `icons/icon-16.png` … `icon-1024.png` | Linux y empaquetadores. |
| `contrast-report.md` | Contraste WCAG de las combinaciones de color. |

## Cómo se ha dibujado

**Diario con cierre** (23-11-2026, elegido por la persona responsable). Es un dibujo vectorial propio:

- **Una agenda personal**, con tapa crema, lomo azul claro y el canto de las hojas.
- **Un corazón** en la tapa, en terracota claro: para quién se prepara.
- **Un cierre con cerradura**, en azul claro: lo que guarda está protegido. Lo separa de la tapa un borde del color de fondo.

**Dónde va cada versión:**
- **Símbolo y logo horizontal:** dentro de un círculo azul.
- **Icono de la app:** el cuadrado redondeado habitual en Windows.
- **Una sola tinta:** la tapa es un hueco en el círculo; el corazón y el cierre vuelven a ser tinta.
- **Hasta 32 px:** sin el canto de las hojas y un poco más grande.

**Historia:** sustituye al escudo con balanza de la fase 0. Antes se probaron el árbol con corazón y la mano que entrega, que la persona responsable descartó.

El nombre se compuso con Inter SemiBold (licencia SIL OFL 1.1), convertido a trazados con `fontTools` y con el kerning de la fuente. Los trazados se guardan en `logo/wordmark.json`, así que mientras el nombre no cambie no hacen falta ni la fuente ni `fontTools`. La fuente no se incluye en el repositorio.

## Regenerar

```text
python design/make_logo.py [--font RUTA/Inter-SemiBold.otf]
python design/make_icons.py
python design/check_contrast.py
```

`make_icons.py` usa `rsvg-convert` si está instalado (Linux). Si no, por ejemplo en Windows, rasteriza con el Chromium de Electron de `desktop/` (`design/render_svg.cjs`).

El nombre «Legado Digital» es provisional: este logo no implica que la marca esté disponible.

## Color

El terracota original `#C87960` no alcanza 4,5:1 como texto sobre el fondo crema (2,99:1). Para texto de acento se usa `terracotaTexto` (`#A5543B`, 4,83:1); el terracota original queda para detalles gráficos y el logotipo.
