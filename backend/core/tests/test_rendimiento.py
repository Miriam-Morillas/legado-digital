"""Pasada de rendimiento: las listas de la app no hacen una consulta por cada elemento (sin «N+1»).

Se mide cuántas consultas hace cada lista con pocos datos y con el cuádruple; el número no debe crecer.
"""

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.test.utils import CaptureQueriesContext

pytestmark = pytest.mark.django_db

LISTS = [
    "/api/v1/inventory/",
    "/api/v1/documents/",
    "/api/v1/people/",
    "/api/v1/packages/",
    "/api/v1/activity/events/",
    "/api/v1/readiness/",
]


@pytest.fixture(autouse=True)
def storage(tmp_path, settings):
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    call_command("create_keys", verbosity=0)


def add(ana, recipient_user, n, start):
    """Añade n elementos de cada tipo, con paquetes que incluyen documento, elemento y destinatario."""
    for i in range(start, start + n):
        item = ana.post("/api/v1/inventory/", {"name": f"Elemento {i}", "category": "fotografias"}, format="json").json()
        doc = ana.post("/api/v1/documents/", {"file": SimpleUploadedFile(f"doc{i}.txt", f"texto {i}".encode())}, format="multipart").json()
        person = ana.post("/api/v1/people/", {"name": f"Persona {i}", "email": f"p{i}@prueba.test", "can_receive": True}, format="json").json()
        body = {"title": f"Paquete {i}", "recipient": recipient_user["id"], "message": f"Mensaje {i}",
                "documents": [doc["id"]], "inventory_items": [item["id"]]}
        assert ana.post("/api/v1/packages/", body, format="json").status_code == 201
        assert person["id"]


def count(client, url):
    with CaptureQueriesContext(connection) as ctx:
        r = client.get(url)
    assert r.status_code == 200, (url, r.content[:200])
    return len(ctx.captured_queries)


def test_las_listas_no_hacen_una_consulta_por_elemento(make_user, client_for):
    ana = client_for(make_user("ana"))
    luis_user = make_user("luis")
    luis = ana.post("/api/v1/people/", {"name": "Luis", "email": luis_user.email, "can_receive": True}, format="json").json()
    ana.post(f"/api/v1/people/{luis['id']}/invite/")
    code = mail.outbox[-1].body.split("Código de invitación:")[1].split()[0]
    assert client_for(luis_user).post("/api/v1/invitations/accept/", {"code": code}, format="json").status_code == 200

    add(ana, luis, 2, 0)
    small = {url: count(ana, url) for url in LISTS}
    add(ana, luis, 6, 2)
    big = {url: count(ana, url) for url in LISTS}
    grows = {url: (small[url], big[url]) for url in LISTS if big[url] > small[url]}
    assert not grows, f"consultas con 2 → 8 elementos de cada tipo: {grows}"


def test_la_lista_de_revision_no_hace_una_consulta_por_caso(make_user, client_for):
    """La revisora ve sus casos con un número fijo de consultas, y se mantiene la separación de funciones."""
    from continuity.models import ContinuityCase
    from people.models import TrustedPerson

    revisora = make_user("revisora", role="revisor")
    client = client_for(revisora)

    def open_cases(n, start):
        for i in range(start, start + n):
            owner = make_user(f"titular{i}")
            ContinuityCase.objects.create(owner=owner, state=ContinuityCase.State.REVISION_PENDIENTE, opened_at=owner.date_joined, state_changed_at=owner.date_joined)

    open_cases(2, 0)
    with CaptureQueriesContext(connection) as small:
        assert len(client.get("/api/v1/review/cases/").json()) == 2
    open_cases(6, 2)
    with CaptureQueriesContext(connection) as big:
        listed = client.get("/api/v1/review/cases/").json()
    assert len(listed) == 8
    assert len(big.captured_queries) == len(small.captured_queries)

    # Si la revisora es persona de confianza de un titular, ese caso no aparece.
    owner = ContinuityCase.objects.first().owner
    TrustedPerson.objects.create(owner=owner, name="Revisora", email=revisora.email, linked_user=revisora, status="aceptada")
    assert len(client.get("/api/v1/review/cases/").json()) == 7
