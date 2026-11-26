from django.core.checks import run_checks
from django.test import SimpleTestCase, override_settings
from django.test.client import RequestFactory
from rest_framework.views import APIView
from rest_framework.response import Response


class ProtectedView(APIView):
    """Vista sin permisos explícitos: hereda los de REST_FRAMEWORK."""

    def get(self, request):
        return Response({"secreto": "no debería verse"})


class DenyByDefaultTests(SimpleTestCase):
    def test_views_without_explicit_permissions_are_denied(self):
        request = RequestFactory().get("/api/v1/algo/")
        response = ProtectedView.as_view()(request)
        response.render()
        self.assertIn(response.status_code, (401, 403))
        self.assertNotIn("secreto", response.content.decode())


class DeployChecksTests(SimpleTestCase):
    def ids(self):
        return {message.id for message in run_checks(include_deployment_checks=True)}

    @override_settings(DEMO_MODE=True)
    def test_demo_mode_fails_deploy_check(self):
        self.assertIn("legado.E001", self.ids())

    @override_settings(DEMO_MODE=False)
    def test_without_demo_mode_no_error(self):
        self.assertNotIn("legado.E001", self.ids())

    @override_settings(DEMO_MODE=True)
    def test_demo_mode_not_reported_outside_deploy(self):
        ids = {message.id for message in run_checks(include_deployment_checks=False)}
        self.assertNotIn("legado.E001", ids)


class PasswordHasherTests(SimpleTestCase):
    def test_argon2_is_default(self):
        from django.contrib.auth.hashers import make_password

        self.assertTrue(make_password("una contraseña larga de prueba").startswith("argon2"))
