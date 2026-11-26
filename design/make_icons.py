#!/usr/bin/env python3
"""Genera los iconos rasterizados a partir de los SVG de design/icons.

Uso:
    python3 design/make_icons.py

Requiere `rsvg-convert` (paquete librsvg2-bin en Debian/Ubuntu) y Pillow solo
para la comprobación final. Salidas en design/icons:

    icon-16.png ... icon-1024.png   PNG para empaquetadores y tiendas
    icon.png                        copia de 512 px (Linux / electron-builder)
    icon.ico                        Windows (16, 24, 32, 48, 64, 128, 256)
    favicon.ico                     web (16, 32, 48)

Los tamaños de 32 px o menos usan la variante simplificada del símbolo.
Los iconos generados se conservan en el repositorio: solo hay que volver a
ejecutar este script si cambia el diseño o el nombre.
"""
from __future__ import annotations

import json
import shutil
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "design" / "icons"
SMALL_MAX = 32  # hasta este tamaño se usa la variante simplificada

PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
FAVICON_SIZES = [16, 32, 48]


def electron_binary() -> Path | None:
    """Electron de desktop/ (ya instalado con pnpm). Sirve para rasterizar en Windows."""
    base = ROOT / "desktop" / "node_modules" / "electron"
    path_txt = base / "path.txt"
    if path_txt.is_file():
        exe = base / "dist" / path_txt.read_text(encoding="utf-8").strip()
        if exe.is_file():
            return exe
    return None


def render_many(jobs: list[tuple[Path, int, Path]]) -> None:
    """Rasteriza con rsvg-convert si existe; si no, con el Chromium de Electron (design/render_svg.cjs)."""
    rsvg = shutil.which("rsvg-convert")
    if rsvg:
        for svg, size, out in jobs:
            subprocess.run([rsvg, "-w", str(size), "-h", str(size), str(svg), "-o", str(out)], check=True)
        return
    electron = electron_binary()
    if not electron:
        sys.exit("Falta rsvg-convert (librsvg2-bin) o Electron en desktop/ (pnpm install) para rasterizar.")
    spec = ICONS / "_trabajos.json"
    spec.write_text(json.dumps([{"svg": str(s), "size": n, "out": str(o)} for s, n, o in jobs]), encoding="utf-8")
    try:
        subprocess.run([str(electron), str(ROOT / "design" / "render_svg.cjs"), str(spec)], check=True)
    finally:
        spec.unlink(missing_ok=True)


def render(svg: Path, size: int, out: Path) -> bytes:
    render_many([(svg, size, out)])
    return out.read_bytes()


def write_ico(path: Path, frames: dict[int, bytes]) -> None:
    """Contenedor ICO con imágenes PNG incrustadas (válido desde Windows Vista)."""
    sizes = sorted(frames)
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries, blobs = b"", b""
    for s in sizes:
        data = frames[s]
        dim = 0 if s >= 256 else s  # 0 significa 256 en el formato ICO
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset)
        blobs += data
        offset += len(data)
    path.write_bytes(header + entries + blobs)


def main() -> None:
    full = ICONS / "app-icon.svg"
    small = ICONS / "app-icon-small.svg"
    fav = ICONS / "favicon.svg"
    for p in (full, small, fav):
        if not p.is_file():
            sys.exit(f"Falta {p.relative_to(ROOT)}: ejecuta antes python3 design/make_logo.py")

    jobs = [(small if s <= SMALL_MAX else full, s, ICONS / f"icon-{s}.png") for s in PNG_SIZES]
    jobs += [(fav, s, ICONS / f"_fav-{s}.png") for s in FAVICON_SIZES]
    render_many(jobs)  # una sola llamada: con Electron, un solo arranque

    frames = {s: (ICONS / f"icon-{s}.png").read_bytes() for s in PNG_SIZES}
    shutil.copyfile(ICONS / "icon-512.png", ICONS / "icon.png")
    write_ico(ICONS / "icon.ico", {s: frames[s] for s in ICO_SIZES})

    fav_frames = {}
    for s in FAVICON_SIZES:
        tmp = ICONS / f"_fav-{s}.png"
        fav_frames[s] = tmp.read_bytes()
        tmp.unlink(missing_ok=True)
    write_ico(ICONS / "favicon.ico", fav_frames)

    for p in sorted(ICONS.glob("*.ico")) + sorted(ICONS.glob("icon*.png")):
        print("escrito", p.relative_to(ROOT))


if __name__ == "__main__":
    main()
