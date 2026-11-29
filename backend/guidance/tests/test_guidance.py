"""E01: asistente «Necesito orientación». Contenido preparado y validado, y lista de trámites propia de cada persona."""

import copy

import pytest

from guidance import content
from guidance.models import GuidanceTask

pytestmark = pytest.mark.django_db
URL = "/api/v1/guidance/"
TASKS = URL + "tasks/"


class TestContent:
    def test_real_content_is_valid_and_complete(self):
        data = content.load()
        assert data["checked_at"] and "no asesoramiento jurídico" in data["disclaimer"]
        for name, topic in data["topics"].items():
            assert topic["title"] and topic["next_step"] and topic["purpose"], name
            # Sin fuente oficial no se dan enlaces; con fuente, todos los enlaces son oficiales
            if topic["source"] is None:
                assert topic["where"] == [], name

    def test_every_option_leads_somewhere(self):
        data = content.load()
        reachable = set()
        for node in data["nodes"].values():
            for opt in node["options"]:
                kind, _, ref = opt["next"].partition(":")
                if kind == "topic":
                    reachable.add(ref)
                elif kind == "plan":
                    reachable.update(data["plans"][ref]["topics"])
        assert reachable == set(data["topics"]), "hay temas a los que no se llega"

    def test_validation_rejects_broken_links_and_unofficial_sources(self):
        data = copy.deepcopy(content.load())
        data["nodes"]["inicio"]["options"][0]["next"] = "topic:no_existe"
        with pytest.raises(content.ContentError, match="no existe"):
            content.validate(data)
        data = copy.deepcopy(content.load())
        data["topics"]["google"]["where"][0]["url"] = "https://evil.example/"
        with pytest.raises(content.ContentError, match="fuentes oficiales"):
            content.validate(data)

    def test_no_invented_deadlines(self):
        """Solo llevan plazo los temas cuya página oficial lo indica (comprobado el 25-11-2026)."""
        with_deadline = {k for k, t in content.load()["topics"].items() if t["deadline"]}
        assert with_deadline == {"seguros", "apple", "microsoft"}


class TestApi:
    def test_requires_session(self, client):
        assert client.get(URL).status_code == 401
        assert client.get(TASKS).status_code == 401

    def test_any_role_can_read_the_guidance(self, make_user, client_for):
        for role in ("titular", "revisor", "aseguradora"):
            assert client_for(make_user(f"u-{role}", role=role)).get(URL).status_code == 200

    def test_task_list_lifecycle(self, make_user, client_for):
        ana = client_for(make_user("ana"))
        r = ana.post(TASKS, {"topic": "defuncion"}, format="json")
        assert r.status_code == 201 and r.json()["status"] == "pendiente" and r.json()["title"] == "Pedir el certificado de defunción"
        assert ana.post(TASKS, {"topic": "defuncion"}, format="json").status_code == 200  # sin duplicados
        pk = r.json()["id"]
        assert ana.patch(f"{TASKS}{pk}/", {"status": "hecho"}, format="json").json()["status_label"] == "Hecho"
        assert ana.patch(f"{TASKS}{pk}/", {"status": "aprobado"}, format="json").status_code == 400
        assert [t["topic"] for t in ana.get(TASKS).json()] == ["defuncion"]
        assert ana.delete(f"{TASKS}{pk}/").status_code == 204
        assert ana.get(TASKS).json() == []

    def test_unknown_topic_is_rejected(self, make_user, client_for):
        r = client_for(make_user("ana")).post(TASKS, {"topic": "../../etc"}, format="json")
        assert r.status_code == 400 and "topic" in r.json()["fields"]

    def test_each_person_only_sees_and_changes_their_own_list(self, make_user, client_for):
        ana, bruno = client_for(make_user("ana")), client_for(make_user("bruno"))
        pk = ana.post(TASKS, {"topic": "google"}, format="json").json()["id"]
        assert bruno.get(TASKS).json() == []
        assert bruno.patch(f"{TASKS}{pk}/", {"status": "hecho"}, format="json").status_code == 404
        assert bruno.delete(f"{TASKS}{pk}/").status_code == 404
        assert GuidanceTask.objects.get(pk=pk).status == "pendiente"

    def test_guidance_grants_no_access_to_any_legacy(self, make_user, client_for):
        """Orientar no cambia permisos: una cuenta nueva sigue sin paquetes recibidos ni casos."""
        luis = client_for(make_user("luis"))
        luis.post(TASKS, {"topic": "legado_digital"}, format="json")
        assert luis.get("/api/v1/received/").json() == []


def test_leak_topic_only_links_and_never_queries_the_service():
    """«¿Aparecen sus cuentas en alguna filtración?»: solo orientación con enlaces oficiales. La app no consulta
    Have I Been Pwned ni le envía datos (decisión del 28-11-2026: lo que no se puede garantizar, no se hace)."""
    from pathlib import Path

    from guidance.content import load

    data = load()
    topic = data["topics"]["filtraciones"]
    assert any(o["next"] == "topic:filtraciones" for o in data["nodes"]["digital"]["options"])
    hosts = {link["url"].split("/")[2] for link in topic["where"]}
    assert hosts == {"haveibeenpwned.com", "www.incibe.es"}
    assert "no consulta este servicio ni le envía ningún dato" in topic["purpose"]
    assert "no garantiza" in topic["purpose"]
    # Ningún código del servidor hace peticiones a ese servicio (solo aparece como enlace en el contenido)
    root = Path(__file__).resolve().parents[2]
    offenders = [
        str(p.relative_to(root))
        for p in root.rglob("*.py")
        if ".venv" not in p.parts and "tests" not in p.parts and p.name != "content.py" and "haveibeenpwned" in p.read_text(encoding="utf-8", errors="ignore")
    ]
    assert offenders == []
