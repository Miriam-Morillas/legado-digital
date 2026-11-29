"""Test de arquitectura (manual de harness: «lo que se puede comprobar, no se pide: se comprueba»).

En las apps del legado, las vistas (controladores) no hacen consultas: las hace el repositorio, que filtra por
propietario dentro de la consulta (SPEC §13.1). Si una vista vuelve a consultar directamente, este test falla.
"""

import re
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
APPS = ["inventory", "people", "documents", "packages"]
QUERY = re.compile(r"\b[A-Z]\w*\.objects\.")


@pytest.mark.parametrize("app", APPS)
def test_views_do_not_query_the_database_directly(app):
    source = (BACKEND / app / "views.py").read_text(encoding="utf-8")
    offending = [f"{app}/views.py:{n}: {line.strip()}" for n, line in enumerate(source.splitlines(), 1) if QUERY.search(line)]
    assert offending == [], "Las consultas van en repositories.py:\n" + "\n".join(offending)


@pytest.mark.parametrize("app", APPS)
def test_repository_filters_by_owner(app):
    source = (BACKEND / app / "repositories.py").read_text(encoding="utf-8")
    assert "owner" in source, f"{app}/repositories.py debe filtrar por propietario"
