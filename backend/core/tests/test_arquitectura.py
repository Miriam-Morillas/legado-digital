"""Test de arquitectura (manual de harness: «lo que se puede comprobar, no se pide: se comprueba»).

Ninguna vista (controlador) consulta la base de datos: lo hace el repositorio de su app, que filtra por propietario
dentro de la consulta (SPEC §13.1). Las apps se descubren solas: una app nueva con `views.py` entra en la prueba.
"""

import re
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
APPS = sorted(p.parent.name for p in BACKEND.glob("*/views.py") if not p.parent.name.startswith("."))
QUERY = re.compile(r"\b[A-Z]\w*\.objects\.")
# Datos sin propietario: los avisos públicos de INCIBE. El resto de repositorios filtra por cuenta u organización.
PUBLIC_DATA = {"alerts"}
# Apps cuya vista no consulta datos propios (salud del servidor y reloj de la demo) o que solo reúnen otros
# repositorios (exportación y plan de primeros pasos).
NO_OWN_REPOSITORY = {"exports", "planning"}


def test_all_known_apps_are_covered():
    expected = {"accounts", "alerts", "continuity", "contracts", "core", "documents", "exports", "guidance",
                "inventory", "packages", "people", "planning"}
    assert expected <= set(APPS)


@pytest.mark.parametrize("app", APPS)
def test_views_do_not_query_the_database_directly(app):
    source = (BACKEND / app / "views.py").read_text(encoding="utf-8")
    offending = [f"{app}/views.py:{n}: {line.strip()}" for n, line in enumerate(source.splitlines(), 1) if QUERY.search(line)]
    assert offending == [], "Las consultas van en repositories.py:\n" + "\n".join(offending)


@pytest.mark.parametrize("app", [a for a in APPS if a not in NO_OWN_REPOSITORY])
def test_each_app_has_its_repository(app):
    assert (BACKEND / app / "repositories.py").exists(), f"{app} necesita repositories.py"


@pytest.mark.parametrize("app", [a for a in APPS if a not in NO_OWN_REPOSITORY | PUBLIC_DATA])
def test_repository_filters_by_owner(app):
    source = (BACKEND / app / "repositories.py").read_text(encoding="utf-8")
    assert re.search(r"\b(owner|user|holder|organization|exclude_user)\b", source), (
        f"{app}/repositories.py debe filtrar por la cuenta o la organización"
    )
