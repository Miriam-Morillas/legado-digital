"""Contenido del asistente: un archivo versionado y revisado (content.json). Se valida al cargarlo."""

import json
from functools import lru_cache
from pathlib import Path

PATH = Path(__file__).with_name("content.json")
OFFICIAL_HOSTS = (
    "https://www.mjusticia.gob.es/",
    "https://www.seg-social.es/",
    "https://sede.agenciatributaria.gob.es/",
    "https://support.google.com/",
    "https://support.apple.com/",
    "https://support.microsoft.com/",
    "https://www.incibe.es/",
    "https://haveibeenpwned.com/",  # solo enlace: la app no consulta ni envía datos a este servicio
)


class ContentError(Exception):
    pass


def validate(data: dict) -> dict:
    topics, nodes, plans = data["topics"], data["nodes"], data.get("plans", {})
    if data["start"] not in nodes:
        raise ContentError("El nodo inicial no existe.")
    for name, node in nodes.items():
        for opt in node["options"]:
            kind, _, ref = opt["next"].partition(":")
            target = {"topic": topics, "plan": plans}.get(kind) if ref else nodes
            key = ref or opt["next"]
            if target is None or key not in target:
                raise ContentError(f"La opción «{opt['label']}» de {name} apunta a algo que no existe: {opt['next']}.")
    for name, plan in plans.items():
        missing = [t for t in plan["topics"] if t not in topics]
        if missing:
            raise ContentError(f"El plan {name} nombra temas inexistentes: {missing}.")
    for name, topic in topics.items():
        for link in topic["where"] + ([topic["source"]] if topic["source"] else []):
            if not link["url"].startswith(OFFICIAL_HOSTS):
                raise ContentError(f"El tema {name} enlaza fuera de las fuentes oficiales permitidas: {link['url']}.")
    return data


@lru_cache(maxsize=1)
def load() -> dict:
    return validate(json.loads(PATH.read_text(encoding="utf-8")))
