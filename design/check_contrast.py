#!/usr/bin/env python3
"""Comprueba el contraste WCAG 2.x de las combinaciones de color de la marca.

Uso:
    python3 design/check_contrast.py            # imprime y escribe design/contrast-report.md
    python3 design/check_contrast.py --check    # solo comprueba (código de salida 1 si falla)

Lee los colores de config/brand.json. Si cambias una paleta, añade o ajusta las
combinaciones de PARES: cada una declara su uso para aplicar el umbral correcto.
  texto      -> 4,5:1 (WCAG 1.4.3, texto normal)
  grafico    -> 3:1   (WCAG 1.4.11, iconos y controles)
  decorativo -> sin umbral; no se debe usar para texto ni para controles
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
C = json.loads((ROOT / "config" / "brand.json").read_text(encoding="utf-8"))["colors"]

THRESHOLD = {"texto": 4.5, "grafico": 3.0, "decorativo": 0.0}

# (primer plano, fondo, uso, descripción)
PARES = [
    ("azulProfundo", "crema", "texto", "Texto principal y títulos sobre el fondo"),
    ("azulProfundo", "superficie", "texto", "Texto principal sobre tarjetas"),
    ("textoSecundario", "crema", "texto", "Texto secundario sobre el fondo"),
    ("textoSecundario", "superficie", "texto", "Texto secundario sobre tarjetas"),
    ("superficie", "azul", "texto", "Texto de botones principales"),
    ("azul", "crema", "texto", "Enlaces sobre el fondo"),
    ("azul", "superficie", "texto", "Enlaces sobre tarjetas"),
    ("terracotaTexto", "crema", "texto", "Etiquetas de acento sobre el fondo"),
    ("terracotaTexto", "superficie", "texto", "Etiquetas de acento sobre tarjetas"),
    ("superficie", "azulProfundo", "texto", "Texto claro sobre bloques azul profundo"),
    ("crema", "azulProfundo", "texto", "Texto crema sobre bloques azul profundo"),
    ("azul", "crema", "grafico", "Iconos, bordes de foco y controles"),
    ("azulProfundo", "crema", "grafico", "Iconos oscuros"),
    ("terracota", "superficie", "grafico", "Acento terracota sobre tarjetas (iconos grandes)"),
    ("terracota", "crema", "decorativo", "Acento del logotipo sobre el fondo (no usar para texto)"),
    ("borde", "crema", "decorativo", "Filetes de separación"),
]


def luminance(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    rgb = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(fg: str, bg: str) -> float:
    a, b = luminance(fg), luminance(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


def main() -> int:
    rows, failures = [], []
    for fg, bg, use, desc in PARES:
        r = ratio(C[fg], C[bg])
        need = THRESHOLD[use]
        ok = r >= need
        if not ok:
            failures.append((fg, bg, r, need))
        verdict = "cumple" if (ok and need) else ("informativo" if not need else "NO CUMPLE")
        rows.append((fg, C[fg], bg, C[bg], use, r, need, verdict, desc))

    for fg, bg, r, need in failures:
        print(f"FALLA {fg} sobre {bg}: {r:.2f}:1 (mínimo {need}:1)", file=sys.stderr)

    if "--check" not in sys.argv:
        lines = [
            "# Informe de contraste de la marca",
            "",
            "Generado por `python3 design/check_contrast.py` a partir de `config/brand.json`.",
            "Cálculo WCAG 2.x con luminancia relativa sRGB. Es una comprobación de color, no una auditoría de accesibilidad completa.",
            "",
            "| Primer plano | Fondo | Uso | Ratio | Mínimo | Resultado | Dónde se usa |",
            "| --- | --- | --- | --- | --- | --- | --- |",
        ]
        for fg, fgx, bg, bgx, use, r, need, verdict, desc in rows:
            mn = f"{need}:1" if need else "—"
            lines.append(f"| {fg} `{fgx}` | {bg} `{bgx}` | {use} | {r:.2f}:1 | {mn} | {verdict} | {desc} |")
        lines += [
            "",
            "Nota: el terracota original `#C87960` no alcanza 4,5:1 como texto sobre el fondo crema. "
            "Para texto de acento se usa `terracotaTexto`; `terracota` queda para detalles gráficos y el logotipo.",
            "",
        ]
        out = ROOT / "design" / "contrast-report.md"
        out.write_text("\n".join(lines), encoding="utf-8")
        print("\n".join(lines))
        print(f"escrito {out.relative_to(ROOT)}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
