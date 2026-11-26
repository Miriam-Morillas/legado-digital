import pytest
from django.core.management import CommandError, call_command
from django.test import override_settings

from accounts.models import User
from inventory.models import InventoryItem

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _keys(tmp_path, settings):
    settings.LEGADO_KEYRING_DIR = str(tmp_path / "llavero")
    settings.LEGADO_DOCUMENTS_DIR = str(tmp_path / "documentos")


@override_settings(DEMO_PASSWORD="clave-de-la-demo-para-pruebas")
def test_seed_is_idempotent_and_creates_every_role():
    call_command("seed_demo", verbosity=0)
    call_command("seed_demo", verbosity=0)
    assert User.objects.count() == 6
    assert set(User.objects.values_list("role", flat=True)) == {"titular", "revisor", "aseguradora"}
    assert all(u.email.endswith("@demo.legado.test") for u in User.objects.all())
    assert InventoryItem.objects.filter(owner__email="ana@demo.legado.test").count() == 4
    assert InventoryItem.objects.filter(owner__email="bruno@demo.legado.test").count() == 1
    assert User.objects.get(email="ana@demo.legado.test").check_password("clave-de-la-demo-para-pruebas")
    from people.models import TrustedPerson

    people = {p.name: p for p in TrustedPerson.objects.filter(owner__email="ana@demo.legado.test")}
    assert set(people) == {"Luis", "Marta"}
    assert people["Luis"].status == "aceptada" and people["Luis"].linked_user.email == "luis@demo.legado.test"
    assert people["Marta"].status == "sin_invitar" and people["Marta"].linked_user is None
    from packages.models import Package
    from packages.serializers import read_message

    packages = {p.title: p for p in Package.objects.filter(owner__email="ana@demo.legado.test")}
    assert set(packages) == {"Para Luis", "Para Marta"}
    assert read_message(packages["Para Luis"]).startswith("Luis, aquí tienes")
    assert not Package.objects.filter(items__inventory_item__name="Diario personal").exists()
    from contracts.models import InsurerMember, Policy

    assert InsurerMember.objects.get(user__email="aseguradora@demo.legado.test").organization.name == "Aseguradora Ficticia S.A."
    assert Policy.objects.get(reference="POL-DEMO-0001").contract.holder.email == "bruno@demo.legado.test"


@override_settings(DEMO_PASSWORD="clave-de-la-demo-para-pruebas")
def test_seed_keeps_changed_password_unless_reset():
    call_command("seed_demo", verbosity=0)
    ana = User.objects.get(email="ana@demo.legado.test")
    ana.set_password("otra-clave-elegida-por-ana")
    ana.save()
    call_command("seed_demo", verbosity=0)
    ana.refresh_from_db()
    assert ana.check_password("otra-clave-elegida-por-ana")
    call_command("seed_demo", "--reset-passwords", verbosity=0)
    ana.refresh_from_db()
    assert ana.check_password("clave-de-la-demo-para-pruebas")


@override_settings(IS_PRODUCTION=True)
def test_seed_refuses_in_production():
    with pytest.raises(CommandError):
        call_command("seed_demo", verbosity=0)
    assert User.objects.count() == 0
