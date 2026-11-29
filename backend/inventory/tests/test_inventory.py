"""M08 y T05: inventario del titular y aislamiento entre titulares con solicitudes directas a la API."""

import pytest
from rest_framework.test import APIClient

from core.models import AuditEvent
from inventory.models import InventoryItem

pytestmark = pytest.mark.django_db

LIST = "/api/v1/inventory/"


def detail(pk):
    return f"{LIST}{pk}/"


ITEM = {
    "name": "Álbum de fotos",
    "category": "fotografias",
    "service_url": "https://fotos.example.test/",
    "instructions": "Descargar y compartir con Luis.",
    "action": "conservar",
    "responsible": "Luis",
    "access_hint": "En mi gestor de contraseñas.",
    "last_reviewed_on": "2026-10-01",
}


@pytest.fixture
def ana(make_user, client_for):
    return client_for(make_user("ana"))


@pytest.fixture
def bruno(make_user, client_for):
    return client_for(make_user("bruno"))


class TestCrud:
    def test_create_read_update_delete(self, ana):
        r = ana.post(LIST, ITEM, format="json")
        assert r.status_code == 201, r.content
        body = r.json()
        assert body["category_label"] == "Fotografías y vídeos"
        assert body["action_label"] == "Conservar"
        pk = body["id"]

        assert ana.get(detail(pk)).json()["name"] == "Álbum de fotos"

        r = ana.patch(detail(pk), {"action": "solicitar_cierre", "name": "  Álbum familiar  "}, format="json")
        assert r.status_code == 200
        assert r.json()["name"] == "Álbum familiar"
        assert r.json()["action"] == "solicitar_cierre"

        assert ana.delete(detail(pk)).status_code == 204
        assert ana.get(detail(pk)).status_code == 404
        actions = list(AuditEvent.objects.filter(target_type="inventoryitem", target_id=pk).values_list("action", flat=True))
        assert sorted(actions) == ["inventario.creado", "inventario.eliminado", "inventario.modificado"]

    def test_persists_in_database(self, ana):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]
        item = InventoryItem.objects.get(pk=pk)
        assert item.owner.email == "ana@prueba.test"
        assert item.instructions == ITEM["instructions"]

    def test_put_is_not_allowed(self, ana):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]
        assert ana.put(detail(pk), ITEM, format="json").status_code == 405

    def test_minimal_item_defaults(self, ana):
        r = ana.post(LIST, {"name": "Correo", "category": "correo"}, format="json")
        assert r.status_code == 201
        assert r.json()["action"] == "sin_decidir"


class TestValidation:
    @pytest.mark.parametrize(
        "change, field",
        [
            ({"name": "   "}, "name"),
            ({"name": "x" * 121}, "name"),
            ({"category": "inventada"}, "category"),
            ({"action": "borrar_todo"}, "action"),
            ({"service_url": "javascript:alert(1)"}, "service_url"),
            ({"service_url": "ftp://example.test/"}, "service_url"),
            ({"last_reviewed_on": "2999-01-01"}, "last_reviewed_on"),
            ({"access_hint": "contraseña: 1234"}, "access_hint"),
            ({"instructions": "La clave = hunter2"}, "instructions"),
        ],
    )
    def test_rejects_invalid_data(self, ana, change, field):
        r = ana.post(LIST, {**ITEM, **change}, format="json")
        assert r.status_code == 400
        assert field in r.json()["fields"]

    def test_owner_cannot_be_forced(self, ana, make_user):
        other = make_user("carla")
        r = ana.post(LIST, {**ITEM, "owner": other.pk}, format="json")
        assert r.status_code == 201
        assert InventoryItem.objects.get(pk=r.json()["id"]).owner.email == "ana@prueba.test"


class TestSearchAndFilter:
    def test_search_and_filters(self, ana):
        ana.post(LIST, ITEM, format="json")
        ana.post(LIST, {"name": "Vídeo por suscripción", "category": "suscripciones", "action": "solicitar_cierre"}, format="json")
        ana.post(LIST, {"name": "Diario", "category": "documentos", "instructions": "privado, sin compartir"}, format="json")

        names = lambda r: sorted(i["name"] for i in r.json())  # noqa: E731
        assert names(ana.get(LIST)) == ["Diario", "Vídeo por suscripción", "Álbum de fotos"]
        assert names(ana.get(LIST, {"q": "suscrip"})) == ["Vídeo por suscripción"]
        assert names(ana.get(LIST, {"q": "LUIS"})) == ["Álbum de fotos"]
        assert names(ana.get(LIST, {"q": "privado"})) == ["Diario"]
        assert names(ana.get(LIST, {"category": "documentos"})) == ["Diario"]
        assert names(ana.get(LIST, {"action": "solicitar_cierre"})) == ["Vídeo por suscripción"]
        assert names(ana.get(LIST, {"category": "no-existe"})) == names(ana.get(LIST))


class TestIsolation:
    """T05 (parte de inventario): Bruno no puede listar, leer, modificar ni borrar lo de Ana cambiando IDs."""

    def test_other_holder_cannot_touch_items(self, ana, bruno):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]

        assert bruno.get(LIST).json() == []
        assert bruno.get(LIST, {"q": "Álbum"}).json() == []
        assert bruno.get(detail(pk)).status_code == 404
        assert bruno.patch(detail(pk), {"name": "Mío"}, format="json").status_code == 404
        assert bruno.delete(detail(pk)).status_code == 404

        item = InventoryItem.objects.get(pk=pk)
        assert item.name == "Álbum de fotos"
        assert ana.get(detail(pk)).status_code == 200

    def test_unauthenticated_is_rejected(self, ana):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]
        anon = APIClient()
        assert anon.get(LIST).status_code == 401
        assert anon.get(detail(pk)).status_code == 401
        assert anon.post(LIST, ITEM, format="json").status_code == 401

    @pytest.mark.parametrize("role", ["revisor", "aseguradora"])
    def test_non_holder_roles_have_no_inventory(self, ana, make_user, client_for, role):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]
        other = client_for(make_user(role, role=role))
        assert other.get(LIST).status_code == 403
        assert other.get(detail(pk)).status_code == 403
        assert other.post(LIST, ITEM, format="json").status_code == 403
        assert other.delete(detail(pk)).status_code == 403

    def test_after_logout_token_no_longer_reads_items(self, ana):
        pk = ana.post(LIST, ITEM, format="json").json()["id"]
        ana.post("/api/v1/auth/logout/")
        assert ana.get(detail(pk)).status_code == 401


class TestActivityEvents:
    def test_only_own_events_without_content(self, ana, bruno):
        ana.post(LIST, ITEM, format="json")
        mine = ana.get("/api/v1/activity/events/").json()
        assert [e["action"] for e in mine][:2] == ["inventario.creado", "sesion.iniciada"]
        assert all(set(e) == {"id", "action", "label", "created_at"} for e in mine)
        assert "Álbum" not in repr(mine)
        theirs = bruno.get("/api/v1/activity/events/").json()
        assert [e["action"] for e in theirs] == ["sesion.iniciada"]
