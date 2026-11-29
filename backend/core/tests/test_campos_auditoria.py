"""Campos de auditoría en las tablas del legado (CLAUDE.md «Base de datos»): quién crea y quién modifica."""

import pytest

from core import audit
from inventory.models import InventoryItem
from people.models import TrustedPerson

pytestmark = pytest.mark.django_db

ITEMS = "/api/v1/inventory/"


def test_create_and_update_record_who(make_user, client_for):
    ana = make_user("ana")
    client = client_for(ana)
    pk = client.post(ITEMS, {"name": "Correo", "category": "correo"}, format="json").json()["id"]
    item = InventoryItem.objects.get(pk=pk)
    assert item.created_by == ana and item.updated_by == ana
    assert item.created_at is not None and item.updated_at is not None

    before = item.updated_at
    assert client.patch(f"{ITEMS}{pk}/", {"name": "Correo personal"}, format="json").status_code == 200
    item.refresh_from_db()
    assert item.created_by == ana and item.updated_by == ana and item.updated_at >= before


def test_people_record_creator(make_user, client_for):
    ana = make_user("ana")
    r = client_for(ana).post("/api/v1/people/", {"name": "Luis", "email": "luis@prueba.test", "relationship": "hermano"}, format="json")
    assert r.status_code == 201, r.content
    person = TrustedPerson.objects.get(pk=r.json()["id"])
    assert person.created_by == ana and person.updated_by == ana


def test_system_writes_leave_it_empty(make_user):
    item = InventoryItem.objects.create(owner=make_user("ana"), name="Correo", category="correo")
    assert item.created_by is None and item.updated_by is None


def test_the_request_user_does_not_leak_to_later_code(make_user, client_for):
    client_for(make_user("ana")).get(ITEMS)
    assert audit.current_user() is None


def test_audit_fields_are_not_writable_from_the_api(make_user, client_for):
    ana, bruno = make_user("ana"), make_user("bruno")
    pk = client_for(ana).post(ITEMS, {"name": "Correo", "category": "correo", "created_by": bruno.pk, "updated_by": bruno.pk}, format="json").json()["id"]
    item = InventoryItem.objects.get(pk=pk)
    assert item.created_by == ana and item.updated_by == ana
