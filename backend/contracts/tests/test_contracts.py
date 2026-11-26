"""M15, M16, T10 y parte de M18: modalidades, aseguradora sin acceso al contenido y sin borrado por impago."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command

from continuity import clock
from contracts.models import InsurerMember, Organization, Policy, ServiceContract
from inventory.models import InventoryItem

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def demo(tmp_path, settings):
    settings.DEMO_MODE = True
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


@pytest.fixture
def world(make_user, client_for):
    org1 = Organization.objects.create(name="Aseguradora Ficticia S.A.")
    org2 = Organization.objects.create(name="Otra Aseguradora Ficticia")
    ins1_user, ins2_user = make_user("seguros1", role="aseguradora"), make_user("seguros2", role="aseguradora")
    InsurerMember.objects.create(user=ins1_user, organization=org1)
    InsurerMember.objects.create(user=ins2_user, organization=org2)
    ana, bruno = client_for(make_user("ana")), client_for(make_user("bruno"))
    item = ana.post("/api/v1/inventory/", {"name": "Diario", "category": "documentos", "instructions": "privado"}, format="json").json()
    doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile("carta.txt", b"secreto de Ana")}, format="multipart").json()
    pkg = ana.post("/api/v1/packages/", {"title": "Para Luis", "message": "mensaje privado"}, format="json").json()
    return dict(ins1=client_for(ins1_user), ins2=client_for(ins2_user), ana=ana, bruno=bruno, item=item, doc=doc, pkg=pkg, org1=org1)


def create_policy(client, ref):
    r = client.post("/api/v1/insurer/policies/", {"reference": ref}, format="json")
    assert r.status_code == 201, r.content
    return r.json()


class TestModalities:
    def test_particular_starts_in_trial_and_payment_is_simulated(self, world):
        body = world["ana"].get("/api/v1/service/").json()
        assert body["modality"] == "particular" and body["status"] == "prueba" and body["simulated"] is True
        r = world["ana"].post("/api/v1/service/simulate-payment/")
        assert r.status_code == 200 and r.json()["status"] == "activo" and r.json()["paid_until"]

    def test_insurer_policy_activation(self, world):
        p = create_policy(world["ins1"], "pol-demo-0001")
        assert p["reference"] == "POL-DEMO-0001" and p["activated"] is False
        stored = Policy.objects.get(pk=p["id"])
        assert p["activation_code"].replace("-", "") not in stored.code_hash
        r = world["bruno"].post("/api/v1/service/activate-policy/", {"code": p["activation_code"].lower()}, format="json")
        assert r.status_code == 200
        assert r.json() | {} == r.json() and r.json()["modality"] == "aseguradora"
        assert r.json()["organization"] == "Aseguradora Ficticia S.A." and r.json()["reference"] == "POL-DEMO-0001"
        # El código no sirve dos veces ni para otra persona
        assert world["ana"].post("/api/v1/service/activate-policy/", {"code": p["activation_code"]}, format="json").status_code == 404
        assert world["bruno"].post("/api/v1/service/simulate-payment/").status_code == 409

    def test_duplicate_reference_and_bad_code(self, world):
        create_policy(world["ins1"], "POL-1")
        assert world["ins1"].post("/api/v1/insurer/policies/", {"reference": "pol-1"}, format="json").status_code == 400
        assert world["ins1"].post("/api/v1/insurer/policies/", {"reference": "a b"}, format="json").status_code == 400
        assert world["ana"].post("/api/v1/service/activate-policy/", {"code": "AAAA-BBBB-CCCC"}, format="json").status_code == 404

    def test_unpaid_never_deletes_data(self, world):
        """M18: el pago vencido (simulado) cambia el estado y no borra nada."""
        world["ana"].post("/api/v1/service/simulate-payment/")
        clock.advance(days=400)
        body = world["ana"].get("/api/v1/service/").json()
        assert body["status"] == "pago_pendiente"
        assert InventoryItem.objects.filter(pk=world["item"]["id"]).exists()
        assert world["ana"].get(f"/api/v1/documents/{world['doc']['id']}/download/").content == b"secreto de Ana"
        assert world["ana"].get("/api/v1/packages/").json()[0]["title"] == "Para Luis"


class TestInsurerPrivacy:
    """M16 y T10: la aseguradora no ve contenido, no exporta, no aprueba ni accede a otra organización."""

    def test_only_minimal_contract_info_of_own_organization(self, world):
        p = create_policy(world["ins1"], "POL-ANA")
        world["ana"].post("/api/v1/service/activate-policy/", {"code": p["activation_code"]}, format="json")
        create_policy(world["ins2"], "POL-OTRA")
        mine = world["ins1"].get("/api/v1/insurer/policies/").json()
        assert mine["organization"] == "Aseguradora Ficticia S.A."
        assert [x["reference"] for x in mine["policies"]] == ["POL-ANA"]
        assert set(mine["policies"][0]) == {"id", "reference", "created_at", "activated", "status", "status_label", "activated_at"}
        text = repr(mine)
        assert "ana@" not in text and "Ana" not in text and "Diario" not in text
        theirs = world["ins2"].get("/api/v1/insurer/policies/").json()
        assert [x["reference"] for x in theirs["policies"]] == ["POL-OTRA"]

    def test_direct_requests_to_private_content_are_rejected(self, world):
        p = create_policy(world["ins1"], "POL-ANA")
        world["ana"].post("/api/v1/service/activate-policy/", {"code": p["activation_code"]}, format="json")
        ins = world["ins1"]
        doc, item, pkg = world["doc"]["id"], world["item"]["id"], world["pkg"]["id"]
        forbidden = [
            ins.get("/api/v1/inventory/"),
            ins.get(f"/api/v1/inventory/{item}/"),
            ins.get("/api/v1/documents/"),
            ins.get(f"/api/v1/documents/{doc}/download/"),
            ins.get("/api/v1/packages/"),
            ins.get(f"/api/v1/packages/{pkg}/"),
            ins.get("/api/v1/people/"),
            ins.get("/api/v1/continuity/"),
            ins.get("/api/v1/received/"),
            ins.get("/api/v1/review/cases/"),
            ins.post("/api/v1/review/cases/1/approve/", {"evidence": "x" * 20}, format="json"),
            ins.get("/api/v1/service/"),
        ]
        assert all(r.status_code == 403 for r in forbidden), [r.status_code for r in forbidden]
        events = ins.get("/api/v1/activity/events/").json()
        assert all(not e["action"].startswith(("inventario.", "documento.", "paquete.")) for e in events)

    def test_holder_cannot_use_insurer_endpoints(self, world):
        assert world["ana"].get("/api/v1/insurer/policies/").status_code == 403
        assert world["ana"].post("/api/v1/insurer/policies/", {"reference": "X-1"}, format="json").status_code == 403

    def test_insurer_without_organization_has_nothing(self, make_user, client_for):
        lone = client_for(make_user("suelta", role="aseguradora"))
        assert lone.get("/api/v1/insurer/policies/").status_code == 403

    def test_constraint_modality_matches_organization(self, world, make_user):
        from django.db import IntegrityError, transaction

        with pytest.raises(IntegrityError), transaction.atomic():
            ServiceContract.objects.create(holder=make_user("x"), modality="aseguradora", organization=None)
