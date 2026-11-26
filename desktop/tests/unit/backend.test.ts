import { describe, expect, it } from "vitest";

import { checkBackend, DEFAULT_BACKEND_URL, parseBackendUrl } from "../../src/main/backend";

const HEALTHY = { status: "ok", service: "legado-digital-backend", api_version: 1, database: "ok", demo_mode: false };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("parseBackendUrl", () => {
  it("usa el backend local por defecto", () => {
    expect(parseBackendUrl(undefined)).toEqual({ ok: true, url: DEFAULT_BACKEND_URL });
    expect(parseBackendUrl("   ")).toEqual({ ok: true, url: DEFAULT_BACKEND_URL });
  });

  it.each([
    ["http://localhost:8000/", "http://localhost:8000"],
    ["http://127.0.0.1:8000", "http://127.0.0.1:8000"],
    ["http://[::1]:8000", "http://[::1]:8000"],
    ["https://demo.example.test/legado//", "https://demo.example.test/legado"],
  ])("acepta %s", (raw, expected) => {
    expect(parseBackendUrl(raw)).toEqual({ ok: true, url: expected });
  });

  it.each([
    ["http://demo.example.test", "https://"],
    ["http://192.168.1.10:8000", "https://"],
    ["ftp://localhost", "http:// o https://"],
    ["file:///etc/passwd", "http:// o https://"],
    ["https://usuario:clave@demo.example.test", "usuario ni contraseña"],
    ["https://demo.example.test/?x=1", "parámetros"],
    ["no es una url", "dirección web"],
  ])("rechaza %s", (raw, reason) => {
    const parsed = parseBackendUrl(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toContain(reason);
  });
});

describe("checkBackend", () => {
  it("informa de la conexión correcta y consulta /api/v1/health/ sin seguir redirecciones", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const status = await checkBackend("http://localhost:8000/", {
      fetch: async (url, init) => {
        seen = { url, init };
        return json({ ...HEALTHY, demo_mode: true });
      },
    });
    expect(status).toEqual({ kind: "ok", url: "http://localhost:8000", apiVersion: 1, demoMode: true, mode: "demo" });
    expect(seen?.url).toBe("http://localhost:8000/api/v1/health/");
    expect(seen?.init.redirect).toBe("error");
    expect(seen?.init.credentials).toBe("omit");
  });

  it("explica que el servidor no está en marcha", async () => {
    const status = await checkBackend(undefined, {
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(status.kind).toBe("unreachable");
    if (status.kind !== "ok") expect(status.message).toContain("está en marcha");
  });

  it("distingue el tiempo de espera agotado", async () => {
    const status = await checkBackend(undefined, {
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    });
    expect(status.kind).toBe("timeout");
  });

  it("detecta la base de datos caída (503)", async () => {
    const status = await checkBackend(undefined, {
      fetch: async () => json({ ...HEALTHY, status: "degraded", database: "error" }, 503),
    });
    expect(status.kind).toBe("degraded");
    if (status.kind !== "ok") expect(status.message).toContain("PostgreSQL");
  });

  it("rechaza otra versión de la API", async () => {
    const status = await checkBackend(undefined, { fetch: async () => json({ ...HEALTHY, api_version: 2 }) });
    expect(status.kind).toBe("incompatible");
  });

  it("reconoce que en la dirección responde otro servicio", async () => {
    const html = new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    expect((await checkBackend(undefined, { fetch: async () => html })).kind).toBe("incompatible");
    expect((await checkBackend(undefined, { fetch: async () => json({ hola: 1 }) })).kind).toBe("incompatible");
  });

  it("muestra el código HTTP si el error no viene del backend", async () => {
    const status = await checkBackend(undefined, { fetch: async () => new Response("boom", { status: 502 }) });
    expect(status).toMatchObject({ kind: "http_error", httpStatus: 502 });
  });

  it("no consulta la red si la dirección no es válida", async () => {
    let called = false;
    const status = await checkBackend("http://servidor-remoto.test", {
      fetch: async () => {
        called = true;
        return json(HEALTHY);
      },
    });
    expect(status.kind).toBe("invalid_config");
    expect(called).toBe(false);
  });

  it("ignora respuestas demasiado grandes", async () => {
    const big = json({ ...HEALTHY, relleno: "x".repeat(70_000) });
    expect((await checkBackend(undefined, { fetch: async () => big })).kind).toBe("incompatible");
  });
});
