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
    """Cliente de API autenticado con un token real obtenido por /login/."""

    def make(user, password=PASSWORD):
        client = APIClient()
        response = client.post("/api/v1/auth/login/", {"email": user.email, "password": password}, format="json")
        assert response.status_code == 200, response.content
        client.credentials(HTTP_AUTHORIZATION=f"Token {response.json()['token']}")
        client.token = response.json()["token"]
        return client

    return make
