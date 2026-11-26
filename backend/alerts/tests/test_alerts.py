"""E02: avisos públicos de INCIBE. Canal de prueba inventado con la misma estructura que el real (RSS 2.0 de Drupal)."""

import io
from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from alerts import feeds, services
from alerts.models import Alert, FeedSync

pytestmark = pytest.mark.django_db
LIST = "/api/v1/alerts/"


def item(n, title, link=None, extra_affected="Usuarios de la aplicación ficticia."):
    link = link or f"https://www.incibe.es/ciudadania/avisos/aviso-de-prueba-{n}"
    desc = (
        f"<span>{title}</span><time>Lun, 23/11/2026 - 10:00</time><div>Aviso</div>"
        f"<div><h2>Recursos Afectados</h2><p>{extra_affected}</p></div>"
        "<div><h2>Descripción</h2><p>Texto de prueba &amp; ejemplo <script>alert(1)</script>con <b>HTML</b>.</p></div>"
        f"<div><h2>Identificador</h2><p>INCIBE-2026-{n:03d}</p></div>"
        "<div><h2>Solución</h2><ul><li>Actualiza la aplicación.</li><li>No abras enlaces dudosos.</li></ul></div>"
        "<div><h2>Etiquetas</h2><p>Fraude</p></div>"
    )
    from xml.sax.saxutils import escape

    return (
        f"<item><title>{escape(title)}</title><link>{link}</link><description>{escape(desc)}</description>"
        f"<pubDate>Mon, {23 - n % 20:02d} Nov 2026 10:00:00 +0000</pubDate><guid isPermaLink=\"false\">{n} at https://www.incibe.es</guid></item>"
    )


def feed(*items):
    return (
        '<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xml:base="https://www.incibe.es/"><channel>'
        "<title>Avisos</title><link>https://www.incibe.es/</link>" + "".join(items) + "</channel></rss>"
    ).encode("utf-8")


class TestParse:
    def test_extracts_sections_as_plain_text(self):
        [a] = feeds.parse(feed(item(1, "Fraude que suplanta a FotoNube")))
        assert a.title == "Fraude que suplanta a FotoNube" and a.identifier == "INCIBE-2026-001"
        assert a.affected == "Usuarios de la aplicación ficticia."
        assert a.summary == "Texto de prueba & ejemplo con HTML." and "alert" not in a.summary and "<" not in a.summary
        assert a.solution == "Actualiza la aplicación. No abras enlaces dudosos."
        assert a.published_at.tzinfo is not None

    def test_rejects_doctype_and_entities(self):
        evil = b'<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><rss><channel></channel></rss>'
        with pytest.raises(feeds.FeedError, match="no permitidas"):
            feeds.parse(evil)

    def test_rejects_invalid_xml(self):
        with pytest.raises(feeds.FeedError, match="formato"):
            feeds.parse(b"<rss><channel><item>")

    def test_skips_links_outside_incibe(self):
        items = feeds.parse(feed(item(1, "Bueno"), item(2, "Enlace ajeno", link="https://evil.example/aviso"), item(3, "Sin https", link="http://www.incibe.es/x")))
        assert [a.title for a in items] == ["Bueno"]

    def test_long_text_is_cut(self):
        long = "palabra " * 200
        [a] = feeds.parse(feed(item(1, "Largo", extra_affected=long)))
        assert len(a.affected) <= feeds.EXCERPT_CHARS + 1 and a.affected.endswith("…")


class FakeResponse(io.BytesIO):
    def __init__(self, data, url):
        super().__init__(data)
        self.url = url

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TestFetch:
    def test_only_known_feeds_and_https_incibe(self):
        seen = []

        def opener(req, timeout):
            seen.append((req.full_url, timeout))
            return FakeResponse(feed(item(1, "A")), req.full_url)

        assert feeds.fetch("cert", opener=opener)
        assert seen == [(feeds.FEEDS["cert"], feeds.TIMEOUT_SECONDS)]
        with pytest.raises(KeyError):
            feeds.fetch("https://evil.example/", opener=opener)

    def test_redirect_outside_incibe_is_refused(self):
        with pytest.raises(feeds.FeedError, match="redirigido"):
            feeds.fetch("cert", opener=lambda req, timeout: FakeResponse(b"x", "https://evil.example/feed"))

    def test_size_limit(self, monkeypatch):
        monkeypatch.setattr(feeds, "MAX_BYTES", 10)
        with pytest.raises(feeds.FeedError, match="tamaño"):
            feeds.fetch("cert", opener=lambda req, timeout: FakeResponse(b"x" * 11, req.full_url))

    def test_network_errors_become_safe_messages(self):
        def boom(req, timeout):
            raise TimeoutError("detalle interno")

        with pytest.raises(feeds.FeedError) as exc:
            feeds.fetch("cert", opener=boom)
        assert "detalle interno" not in str(exc.value) and "TimeoutError" in str(exc.value)


class TestSync:
    def test_sync_is_idempotent_and_records_state(self):
        data = feed(item(1, "Uno"), item(2, "Dos"))
        services.sync_source("ciudadania", data=data)
        services.sync_source("ciudadania", data=data)
        assert Alert.objects.count() == 2
        state = FeedSync.objects.get(source="ciudadania")
        assert state.last_success_at and state.last_error == "" and state.items_seen == 2

    def test_failure_keeps_old_alerts_and_is_reported(self):
        services.sync_source("cert", data=feed(item(1, "Uno")))
        services.sync_source("cert", data=b"<rss><roto")
        state = FeedSync.objects.get(source="cert")
        assert Alert.objects.count() == 1 and state.last_error and state.last_attempt_at > state.last_success_at

    def test_command_from_file(self, tmp_path):
        f = tmp_path / "c.xml"
        f.write_bytes(feed(item(5, "Desde archivo")))
        call_command("sync_incibe", "--from-file", f"cert={f}", stdout=io.StringIO())
        assert Alert.objects.get().title == "Desde archivo"

    def test_command_refuses_too_frequent_loop(self):
        from django.core.management import CommandError

        with pytest.raises(CommandError, match="600"):
            call_command("sync_incibe", "--loop", "60")


class TestApi:
    def test_requires_session(self, client):
        assert client.get(LIST).status_code == 401

    def test_list_with_sources_and_possible_relevance(self, make_user, client_for):
        services.sync_source("ciudadania", data=feed(item(1, "Fraude que suplanta a FotoNube"), item(2, "Otro aviso sin relación")))
        ana = client_for(make_user("ana"))
        ana.post("/api/v1/inventory/", {"name": "Álbum", "category": "fotografias", "service_url": "https://www.fotonube.es/"}, format="json")
        body = ana.get(LIST).json()
        assert {s["id"] for s in body["sources"]} == {"ciudadania", "cert"}
        cert = next(s for s in body["sources"] if s["id"] == "cert")
        assert cert["stale"] is True and cert["last_success_at"] is None  # nunca sincronizado: no se presenta como actual
        by_title = {a["title"]: a for a in body["alerts"]}
        hit = by_title["Fraude que suplanta a FotoNube"]["relevance"]
        assert hit == [{"item_id": hit[0]["item_id"], "item_name": "Álbum", "term": "fotonube"}]
        assert by_title["Otro aviso sin relación"]["relevance"] == []
        assert by_title["Fraude que suplanta a FotoNube"]["link"].startswith("https://www.incibe.es/")

    def test_relevance_uses_only_own_inventory(self, make_user, client_for):
        services.sync_source("ciudadania", data=feed(item(1, "Fraude que suplanta a FotoNube")))
        ana = client_for(make_user("ana"))
        ana.post("/api/v1/inventory/", {"name": "FotoNube", "category": "fotografias"}, format="json")
        bruno = client_for(make_user("bruno"))
        assert bruno.get(LIST).json()["alerts"][0]["relevance"] == []

    def test_old_copy_is_marked_stale(self, make_user, client_for):
        services.sync_source("cert", data=feed(item(1, "Uno")))
        FeedSync.objects.filter(source="cert").update(last_success_at=timezone.now() - timedelta(days=3))
        body = client_for(make_user("ana")).get(LIST).json()
        assert next(s for s in body["sources"] if s["id"] == "cert")["stale"] is True

    def test_sync_endpoint_is_throttled(self, make_user, client_for, monkeypatch):
        monkeypatch.setattr(services, "sync_all", lambda: [])
        client = client_for(make_user("ana"))
        codes = [client.post(LIST + "sync/").status_code for _ in range(7)]
        assert codes[:6] == [200] * 6 and codes[6] == 429
