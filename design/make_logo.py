#!/usr/bin/env python3
"""Genera los SVG de marca a partir de config/brand.json.

Uso:
    python3 design/make_logo.py [--font RUTA_A_FUENTE.otf]

Salida (carpeta design/logo y design/icons):
    symbol.svg, symbol-color.svg, symbol-simple.svg,
    logo-horizontal.svg, logo-horizontal-mono.svg, favicon.svg, app-icon.svg

El símbolo es el «diario con cierre» (23-11-2026, elegido por la persona
responsable): una agenda personal con un corazón en la tapa y un cierre con
cerradura. Habla de lo que la app guarda —tus cosas, ordenadas y protegidas— y
de para quién —la gente que quieres—. Sustituye a la «mano que entrega», que a
su vez sustituyó al escudo con balanza de la fase 0.

El nombre se convierte a trazados vectoriales con fontTools para que el logo no
dependa de ninguna fuente instalada. Los trazados se guardan en
design/logo/wordmark.json: si no está la fuente pero el nombre no ha cambiado,
se reutilizan. Solo hace falta la fuente (y fontTools) para un nombre nuevo.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRAND = json.loads((ROOT / "config" / "brand.json").read_text(encoding="utf-8"))
C = BRAND["colors"]
WORDMARK_CACHE = ROOT / "design" / "logo" / "wordmark.json"

# ---------------------------------------------------------------- símbolo (lienzo 64x64)
COVER = "M20 8H44A5 5 0 0 1 49 13V51A5 5 0 0 1 44 56H20A5 5 0 0 1 15 51V13A5 5 0 0 1 20 8Z"
SPINE = "M20 8H23V56H20A5 5 0 0 1 15 51V13A5 5 0 0 1 20 8Z"  # lomo
PAGES = "M44 12H46.5A2.5 2.5 0 0 1 49 14.5V49.5A2.5 2.5 0 0 1 46.5 52H44"  # canto de las hojas
HEART = (
    "M34.5 33C29.9 29.7 27.4 27.3 27.4 24.6C27.4 22.5 29.1 21 31 21C32.5 21 33.8 21.8 34.5 23.1"
    "C35.2 21.8 36.5 21 38 21C39.9 21 41.6 22.5 41.6 24.6C41.6 27.3 39.1 29.7 34.5 33Z"
)
HEART_T = "translate(34.5 27) scale(1.25) translate(-34.5 -27)"
STRAP = (38.5, 38, 18, 12, 3.5)  # x, y, ancho, alto, radio del cierre (con un borde del color de fondo)
KEYHOLE = "M47.5 43.6V46"


def diary(cover: str, spine: str, heart: str, strap: str, gap: str, lock: str, detail: bool = True) -> str:
    """El diario. gap es el color de fondo: separa el cierre de la tapa. detail=False: sin canto de hojas."""
    x, y, w, h, r = STRAP
    parts = [f'<path d="{COVER}" fill="{cover}"/>', f'<path d="{SPINE}" fill="{spine}"/>']
    if detail:
        parts.append(f'<path d="{PAGES}" fill="none" stroke="{C["borde"]}" stroke-width="1.2"/>')
    parts += [
        f'<path d="{HEART}" fill="{heart}" transform="{HEART_T}"/>',
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{gap}"/>',
        f'<rect x="{x + 1.5}" y="{y + 1.5}" width="{w - 3}" height="{h - 3}" rx="{r - 1}" fill="{strap}"/>',
        f'<circle cx="47.5" cy="43" r="1.6" fill="{lock}"/>',
        f'<path d="{KEYHOLE}" stroke="{lock}" stroke-width="1.5" stroke-linecap="round"/>',
    ]
    return "".join(parts)


DISC_T = "translate(32 32) scale(0.8) translate(-35.5 -32)"  # el diario, centrado dentro del círculo


def symbol_group(disc: str, cover: str, spine: str, heart: str, strap: str, detail: bool = True) -> str:
    """Símbolo en un círculo de color (lienzo 64x64)."""
    return (
        f'<circle cx="32" cy="32" r="30" fill="{disc}"/>'
        f'<g transform="{DISC_T}">{diary(cover, spine, heart, strap, disc, disc, detail)}</g>'
    )


def symbol_mono(ink: str, detail: bool = True, uid: str = "ldm") -> str:
    """Una sola tinta: círculo de color con el diario en hueco; el corazón y el cierre vuelven a ser tinta."""
    x, y, w, h, r = STRAP
    inner = (
        f'<path d="{COVER}" fill="#000"/>'
        f'<path d="{HEART}" fill="#fff" transform="{HEART_T}"/>'
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="#000"/>'
        f'<rect x="{x + 1.5}" y="{y + 1.5}" width="{w - 3}" height="{h - 3}" rx="{r - 1}" fill="#fff"/>'
        f'<circle cx="47.5" cy="43" r="1.6" fill="#000"/>'
        f'<path d="{KEYHOLE}" stroke="#000" stroke-width="1.5" stroke-linecap="round"/>'
    )
    return (
        f'<defs><mask id="{uid}-huecos" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">'
        f'<circle cx="32" cy="32" r="30" fill="#fff"/><g transform="{DISC_T}">{inner}</g></mask></defs>'
        f'<circle cx="32" cy="32" r="30" fill="{ink}" mask="url(#{uid}-huecos)"/>'
    )


# ---------------------------------------------------------------- texto a trazados
class Face:
    def __init__(self, path: str):
        from fontTools.ttLib import TTFont  # solo hace falta para componer un nombre nuevo

        self.font = TTFont(path)
        self.gs = self.font.getGlyphSet()
        self.cmap = self.font.getBestCmap()
        self.upm = self.font["head"].unitsPerEm
        self.kern_lookups = self._kern_lookups()

    def _kern_lookups(self):
        if "GPOS" not in self.font:
            return []
        gpos = self.font["GPOS"].table
        idx = sorted(
            {
                i
                for fr in gpos.FeatureList.FeatureRecord
                if fr.FeatureTag == "kern"
                for i in fr.Feature.LookupListIndex
            }
        )
        return [gpos.LookupList.Lookup[i] for i in idx]

    def kern(self, left: str, right: str) -> int:
        total = 0
        for lk in self.kern_lookups:
            for st in lk.SubTable:
                if getattr(st, "ExtSubTable", None) is not None:
                    st = st.ExtSubTable
                if getattr(st, "LookupType", None) != 2:
                    continue
                cov = st.Coverage.glyphs
                if left not in cov:
                    continue
                if st.Format == 1:
                    ps = st.PairSet[cov.index(left)]
                    hit = next((p for p in ps.PairValueRecord if p.SecondGlyph == right), None)
                    if hit is not None:
                        total += getattr(hit.Value1, "XAdvance", 0) or 0
                        break
                elif st.Format == 2:
                    c1 = st.ClassDef1.classDefs.get(left, 0)
                    c2 = st.ClassDef2.classDefs.get(right, 0)
                    v = st.Class1Record[c1].Class2Record[c2].Value1
                    adj = getattr(v, "XAdvance", 0) or 0 if v is not None else 0
                    if adj or right in st.ClassDef2.classDefs:
                        total += adj
                        break
        return total

    def path(self, text: str, size: float, x: float, baseline: float) -> tuple[str, float]:
        """Trazado SVG del texto y anchura final (en unidades del lienzo)."""
        from fontTools.pens.svgPathPen import SVGPathPen
        from fontTools.pens.transformPen import TransformPen

        scale = size / self.upm
        pen = SVGPathPen(self.gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        cursor = 0.0
        names = [self.cmap[ord(ch)] for ch in text]
        for i, name in enumerate(names):
            tp = TransformPen(pen, (scale, 0, 0, -scale, x + cursor * scale, baseline))
            self.gs[name].draw(tp)
            cursor += self.gs[name].width
            if i + 1 < len(names):
                cursor += self.kern(name, names[i + 1])
        return pen.getCommands(), cursor * scale

    def advance(self, text: str, size: float) -> float:
        return self.path(text, size, 0, 0)[1]


def find_font(cli_font: str | None) -> str | None:
    cands = []
    if cli_font:
        cands.append(cli_font)
    if os.environ.get("LEGADO_FONT"):
        cands.append(os.environ["LEGADO_FONT"])
    wf = BRAND["wordmarkFont"]
    cands += [str(ROOT / p) for p in [wf.get("regularFile", "")] if p]
    cands += wf.get("fallbackFiles", [])
    for c in cands:
        if c and Path(c).is_file():
            return c
    return None


# ---------------------------------------------------------------- nombre (trazados)
WORD_X = 64 + 14.0  # el nombre empieza tras el símbolo y un hueco


def compose_wordmark(face: Face) -> dict:
    size, baseline = 30.0, 42.5
    parts = BRAND["wordmarkParts"]
    x, words = WORD_X, []
    space = face.advance(" ", size)
    for i, word in enumerate(parts):
        d, w = face.path(word, size, x, baseline)
        words.append(d)
        x += w + (space if i + 1 < len(parts) else 0)
    return {"name": BRAND["name"], "wordmarkParts": parts, "paths": words, "end": round(x, 2)}


def wordmark_from_previous_logo() -> dict | None:
    """Recupera los trazados del nombre de un logo horizontal ya generado (los que empiezan tras el símbolo)."""
    old = ROOT / "design" / "logo" / "logo-horizontal.svg"
    stamp = ROOT / "design" / "logo" / "brand-stamp.json"
    if not old.is_file() or not stamp.is_file():
        return None
    if json.loads(stamp.read_text(encoding="utf-8")).get("name") != BRAND["name"]:
        return None
    svg = old.read_text(encoding="utf-8")
    paths = [d for d in re.findall(r'<path d="([^"]+)" fill="#[0-9A-Fa-f]{6}"/>', svg)
             if (m := re.match(r"M\s*([\d.]+)", d)) and float(m.group(1)) >= WORD_X - 4]
    width = re.search(r'viewBox="0 0 ([\d.]+) 64"', svg)
    if len(paths) != len(BRAND["wordmarkParts"]) or not width:
        return None
    return {"name": BRAND["name"], "wordmarkParts": BRAND["wordmarkParts"], "paths": paths, "end": float(width.group(1)) - 2}


def load_wordmark(cli_font: str | None) -> dict:
    font = find_font(cli_font)
    if font:
        data = compose_wordmark(Face(font))
    else:
        data = None
        if WORDMARK_CACHE.is_file():
            cached = json.loads(WORDMARK_CACHE.read_text(encoding="utf-8"))
            if cached.get("name") == BRAND["name"] and cached.get("wordmarkParts") == BRAND["wordmarkParts"]:
                data = cached
        data = data or wordmark_from_previous_logo()
        if data is None:
            sys.exit(
                "No encuentro la fuente del nombre y no hay trazados guardados para «" + BRAND["name"] + "». "
                "Pasa --font RUTA.otf (por ejemplo Inter SemiBold, licencia OFL) o define LEGADO_FONT."
            )
        print("nombre: se reutilizan los trazados guardados (no hace falta la fuente)")
    WORDMARK_CACHE.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return data


# ---------------------------------------------------------------- composición
def svg_doc(view_box: str, body: str, title: str, extra_attrs: str = "") -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}" role="img" '
        f'aria-labelledby="t"{extra_attrs}><title id="t">{title}</title>{body}</svg>\n'
    )


def color_symbol(uid: str = "", detail: bool = True) -> str:
    return symbol_group(C["azul"], C["superficie"], C["azulClaro"], C["terracotaClaro"], C["azulClaro"], detail)


def horizontal(wm: dict, color: bool) -> str:
    inks = [C["azulProfundo"], C["azul"] if color else C["azulProfundo"]]
    words = "".join(f'<path d="{d}" fill="{inks[min(i, 1)]}"/>' for i, d in enumerate(wm["paths"]))
    sym = color_symbol() if color else symbol_mono(C["azulProfundo"], uid="ldhm")
    return svg_doc(f"0 0 {round(wm['end'] + 2, 1)} 64", sym + words, BRAND["name"])


def app_icon(detail: bool = True) -> str:
    """Cuadrado redondeado azul con el diario (viewBox 1024). detail=False: variante de 16-32 px, más grande."""
    k = 13.6 if detail else 15.6
    off_x = (1024 - 64 * k) / 2 - 3.5 * k  # el diario con su cierre ocupa x 15-56.5: se centra
    off_y = (1024 - 64 * k) / 2
    body = (
        f'<rect width="1024" height="1024" rx="224" fill="{C["azul"]}"/>'
        f'<g transform="translate({off_x:.1f} {off_y:.1f}) scale({k})">'
        f'{diary(C["superficie"], C["azulClaro"], C["terracotaClaro"], C["azulClaro"], C["azul"], C["azul"], detail)}</g>'
    )
    return svg_doc("0 0 1024 1024", body, BRAND["name"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--font")
    args = ap.parse_args()
    wm = load_wordmark(args.font)

    name = BRAND["name"]
    logo = ROOT / "design" / "logo"
    icons = ROOT / "design" / "icons"
    logo.mkdir(parents=True, exist_ok=True)
    icons.mkdir(parents=True, exist_ok=True)

    files = {
        logo / "symbol.svg": svg_doc("0 0 64 64", symbol_mono("currentColor", uid="lds"), name, ' color="' + C["azulProfundo"] + '"'),
        logo / "symbol-color.svg": svg_doc("0 0 64 64", color_symbol(), name),
        logo / "symbol-simple.svg": svg_doc(
            "0 0 64 64", symbol_mono("currentColor", detail=False, uid="ldss"), name, ' color="' + C["azul"] + '"'
        ),
        logo / "logo-horizontal.svg": horizontal(wm, color=True),
        logo / "logo-horizontal-mono.svg": horizontal(wm, color=False),
        icons / "favicon.svg": svg_doc("0 0 64 64", color_symbol(detail=False), name),
        icons / "app-icon.svg": app_icon(),
        icons / "app-icon-small.svg": app_icon(detail=False),
    }
    for path, content in files.items():
        path.write_text(content, encoding="utf-8")
        print("escrito", path.relative_to(ROOT))

    # Sello que permite a web/build.mjs detectar un logo desactualizado tras cambiar el nombre.
    stamp = logo / "brand-stamp.json"
    stamp.write_text(
        json.dumps({"name": name, "wordmarkParts": BRAND["wordmarkParts"]}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print("escrito", stamp.relative_to(ROOT))


if __name__ == "__main__":
    main()
