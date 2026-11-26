from unittest import mock

from django.db import OperationalError
from django.test import TestCase, override_settings
from django.urls import reverse


class HealthTests(TestCase):
    url = reverse("core:health")

    def test_ok_with_database(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "status": "ok",
                "service": "legado-digital-backend",
                "api_version": 1,
                "database": "ok",
                "demo_mode": False,
                "mode": "demo",
            },
        )
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertEqual(response["Cache-Control"], "no-store")

    @override_settings(DEMO_MODE=True)
    def test_reports_demo_mode(self):
        self.assertIs(self.client.get(self.url).json()["demo_mode"], True)

    def test_database_down_is_503_without_details(self):
        with mock.patch("core.views.connection.cursor", side_effect=OperationalError("host=secreto password=x")):
            with self.assertLogs("core.views", level="WARNING"):
                response = self.client.get(self.url)
        self.assertEqual(response.status_code, 503)
        body = response.json()
        self.assertEqual(body["status"], "degraded")
        self.assertEqual(body["database"], "error")
        self.assertNotIn("secreto", response.content.decode())

    def test_only_safe_methods(self):
        response = self.client.post(self.url, {}, content_type="application/json")
        self.assertEqual(response.status_code, 405)
        self.assertEqual(response.json()["error"], "method_not_allowed")

    def test_json_even_if_browser_asks_for_html(self):
        response = self.client.get(self.url, HTTP_ACCEPT="text/html")
        # Sin API navegable: o JSON o 406, nunca HTML.
        self.assertNotIn("text/html", response["Content-Type"])

    def test_security_headers(self):
        response = self.client.get(self.url)
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response["X-Frame-Options"], "DENY")
        self.assertEqual(response["Referrer-Policy"], "no-referrer")

    def test_unknown_route_is_json_404(self):
        response = self.client.get("/api/v1/no-existe/")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"], "not_found")
