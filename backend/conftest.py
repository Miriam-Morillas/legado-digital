import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

PASSWORD = "una-clave-de-prueba-larga"


@pytest.fixture(autouse=True)
def _clear_throttles():
    """Los límites de intentos se guardan en caché: cada prueba empieza de cero."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def make_user(db):
    from accounts.models import User

    def make(key="ana", role="titular", password=PASSWORD):
        return User.objects.create_user(f"{key}@prueba.test", password, display_name=key.title(), role=role)

    return make


@pytest.fixture
def client_for():
    """Cliente de API con una sesión real obtenida por /login/ (la cookie la guarda el propio cliente)."""

    def make(user, password=PASSWORD):
        from accounts import sessions

        client = APIClient()
        response = client.post("/api/v1/auth/login/", {"email": user.email, "password": password}, format="json")
        assert response.status_code == 200, response.content
        client.token = response.cookies[sessions.cookie_name()].value
        return client

    return make
