"""Lectura de los canales RSS oficiales de INCIBE (comprobados el 25-11-2026).

Defensas: lista cerrada de direcciones (no se acepta ninguna URL de fuera), solo HTTPS en www.incibe.es también tras
redirecciones, tiempo y tamaño máximos, rechazo de XML con DOCTYPE o entidades, y enlaces de los avisos limitados a
www.incibe.es. El contenido se trata como datos: se guarda en texto plano y recortado, nunca como HTML.
"""

import html
import re
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser

ORIGIN = "https://www.incibe.es/"
FEEDS = {
    "ciudadania": ORIGIN + "ciudadania/avisos/feed",
    "cert": ORIGIN + "incibe-cert/alerta-temprana/avisos/feed",
}
MAX_BYTES = 3_000_000
TIMEOUT_SECONDS = 15
USER_AGENT = "LegadoDigital-demo/0.1 (lectura de avisos publicos)"
EXCERPT_CHARS = 420


class FeedError(Exception):
    """Fallo al leer o interpretar un canal. El mensaje es apto para mostrarse (sin detalles internos)."""


@dataclass
class ParsedAlert:
    guid: str
    title: str
    link: str
    published_at: datetime
    identifier: str
    affected: str
    summary: str
    solution: str


def fetch(source: str, opener=urllib.request.urlopen) -> bytes:
    url = FEEDS[source]  # KeyError si no es un canal conocido: nunca se pide una URL arbitraria
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml"})
    try:
        with opener(request, timeout=TIMEOUT_SECONDS) as response:
            final = response.geturl()
            if not final.startswith(ORIGIN):
                raise FeedError("El canal ha redirigido fuera de www.incibe.es; no se ha leído.")
            data = response.read(MAX_BYTES + 1)
    except FeedError:
        raise
    except Exception as exc:  # red, DNS, TLS, HTTP o tiempo agotado
        raise FeedError(f"No se ha podido conectar con INCIBE ({type(exc).__name__}).") from None
    if len(data) > MAX_BYTES:
        raise FeedError("El canal supera el tamaño máximo permitido; no se ha leído.")
    return data


class _Text(HTMLParser):
    """Convierte el HTML de la descripción en líneas de texto; ignora scripts y estilos."""

    BLOCKS = {"p", "div", "li", "h1", "h2", "h3", "h4", "tr", "br", "span", "td", "th", "time"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        elif tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def html_to_lines(fragment: str) -> list[str]:
    parser = _Text()
    parser.feed(fragment)
    parser.close()
    text = html.unescape("".join(parser.parts))
    return [re.sub(r"\s+", " ", line).strip() for line in text.split("\n") if line.strip()]


SECTIONS = {"recursos afectados": "affected", "descripción": "summary", "identificador": "identifier", "solución": "solution"}
STOP = {"detalle", "listado de referencias", "etiquetas", "referencias"}


def excerpt(lines: list[str], limit: int = EXCERPT_CHARS) -> str:
    text = " ".join(lines).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"


def split_sections(lines: list[str]) -> dict[str, str]:
    found: dict[str, list[str]] = {}
    current = None
    for line in lines:
        key = line.lower().rstrip(":")
        if key in SECTIONS:
            current = SECTIONS[key]
            found.setdefault(current, [])
        elif key in STOP:
            current = None
        elif current:
            found[current].append(line)
    out = {name: excerpt(found.get(name, [])) for name in ("affected", "summary", "solution")}
    ident = " ".join(found.get("identifier", []))
    match = re.search(r"INCIBE-\d{4}-\d+", ident)
    out["identifier"] = match.group(0) if match else ""
    return out


def parse(data: bytes) -> list[ParsedAlert]:
    head = data[:4096].lower()
    if b"<!doctype" in head or b"<!entity" in data.lower():
        raise FeedError("El canal contiene declaraciones XML no permitidas; no se ha leído.")
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        raise FeedError("El canal no tiene un formato RSS válido.") from None
    alerts: list[ParsedAlert] = []
    for item in root.iter("item"):
        title = re.sub(r"\s+", " ", item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        guid = (item.findtext("guid") or link).strip()
        if not title or not link.startswith(ORIGIN) or not guid:
            continue  # se descartan avisos sin título o con enlaces fuera de www.incibe.es
        try:
            published = parsedate_to_datetime(item.findtext("pubDate") or "")
        except (TypeError, ValueError):
            continue
        if published.tzinfo is None:
            continue
        sections = split_sections(html_to_lines(item.findtext("description") or ""))
        alerts.append(
            ParsedAlert(
                guid=guid[:200],
                title=title[:300],
                link=link[:500],
                published_at=published,
                identifier=sections["identifier"],
                affected=sections["affected"],
                summary=sections["summary"],
                solution=sections["solution"],
            )
        )
    return alerts
