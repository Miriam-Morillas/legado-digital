import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it } from "vitest";

import { isCommonPassword } from "../../src/main/commonPasswords";
import { latestOnly, runReview } from "../../src/renderer/passwordReviewLogic";
import type { PasswordCheck } from "../../src/shared/types";
import {
  checkBreaches,
  checkLocal,
  countInRange,
  PWNED_RANGE_URL,
  type RangeFetch,
  sha1Hex,
  splitHash,
  USER_AGENT,
} from "../../src/main/passwordCheck";

// Contraseña inventada para las pruebas (no es de nadie). Las respuestas de rango se construyen a mano a partir de su hash.
const TEST_PASSWORD = "cuaderno-de-prueba-para-vitest";
const HASH = createHash("sha1").update(TEST_PASSWORD).digest("hex").toUpperCase();
const PREFIX = HASH.slice(0, 5);
const SUFFIX = HASH.slice(5);
const fakeSuffix = (n: number) => n.toString(16).toUpperCase().padStart(35, "0");
const FIXED_NOW = () => new Date("2026-11-28T10:00:00Z");

type Call = { url: string; init: Parameters<RangeFetch>[1] };

function fakeFetch(body: string, status = 200): { fetch: RangeFetch; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return { ok: status >= 200 && status < 300, status, text: async () => body };
    },
  };
}

describe("hash y prefijo", () => {
  it("el SHA-1 va en mayúsculas y el prefijo tiene 5 caracteres", () => {
    expect(sha1Hex(TEST_PASSWORD)).toBe(HASH);
    const { prefix, suffix } = splitHash(sha1Hex(TEST_PASSWORD));
    expect(prefix).toMatch(/^[0-9A-F]{5}$/);
    expect(prefix).toBe(PREFIX);
    expect(suffix).toHaveLength(35);
    expect(prefix + suffix).toBe(HASH);
  });

  it("rechaza algo que no es un SHA-1 en mayúsculas", () => {
    expect(() => splitHash(HASH.toLowerCase())).toThrow();
    expect(() => splitHash("ABC")).toThrow();
  });
});

describe("petición a Pwned Passwords", () => {
  it("solo envía el prefijo, con relleno y un User-Agent genérico, y nada más", async () => {
    const { fetch, calls } = fakeFetch(`${fakeSuffix(1)}:3\r\n`);
    await checkBreaches(TEST_PASSWORD, { fetch, now: FIXED_NOW });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe(`${PWNED_RANGE_URL}${PREFIX}`);
    expect(url.startsWith("https://api.pwnedpasswords.com/range/")).toBe(true);
    expect(url.slice(PWNED_RANGE_URL.length)).toMatch(/^[0-9A-F]{5}$/);
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ "Add-Padding": "true", "User-Agent": USER_AGENT });
    expect(init.redirect).toBe("error");
    expect("body" in init).toBe(false);
    // Ni la contraseña ni el resto del hash aparecen en nada de lo que se entrega a la petición.
    const sent = JSON.stringify({ url, headers: init.headers, method: init.method, redirect: init.redirect });
    expect(sent).not.toContain(TEST_PASSWORD);
    expect(sent).not.toContain(SUFFIX);
    expect(sent.toLowerCase()).not.toContain(HASH.toLowerCase());
    expect(USER_AGENT).not.toMatch(/@|windows|linux|usuario/i);
  });

  it("la revisión local no hace ninguna petición", () => {
    const original = globalThis.fetch;
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      throw new Error("sin red");
    }) as typeof fetch;
    try {
      expect(checkLocal("password123").kind).toBe("common");
      expect(checkLocal("cuaderno-de-prueba-para-vitest").kind).toBe("not-common");
    } finally {
      globalThis.fetch = original;
    }
    expect(called).toBe(false);
  });

  it("el resultado no contiene la contraseña ni el hash", async () => {
    const { fetch } = fakeFetch(`${SUFFIX}:42\r\n`);
    const r = await checkBreaches(TEST_PASSWORD, { fetch, now: FIXED_NOW });
    const text = JSON.stringify(r);
    expect(text).not.toContain(TEST_PASSWORD);
    expect(text).not.toContain(SUFFIX);
    expect(text).not.toContain(PREFIX);
  });
});

describe("respuesta de rango", () => {
  it("cuenta las apariciones del sufijo propio", async () => {
    const body = [`${fakeSuffix(1)}:7`, `${SUFFIX}:1234`, `${fakeSuffix(2)}:2`].join("\r\n");
    const { fetch } = fakeFetch(body);
    const r = await checkBreaches(TEST_PASSWORD, { fetch, now: FIXED_NOW });
    expect(r).toEqual({ kind: "pwned", count: 1234, checkedAt: "2026-11-28T10:00:00.000Z", source: expect.stringContaining("Pwned Passwords") });
  });

  it("ignora las líneas de relleno (recuento 0), también si coinciden con el sufijo", async () => {
    const body = [`${fakeSuffix(1)}:0`, `${SUFFIX}:0`, `${fakeSuffix(3)}:0`, `${fakeSuffix(4)}:5`].join("\r\n");
    const { fetch } = fakeFetch(body);
    const r = await checkBreaches(TEST_PASSWORD, { fetch, now: FIXED_NOW });
    expect(r.kind).toBe("not-found");
    expect(countInRange(body, SUFFIX)).toBe(0);
  });

  it("compara el sufijo sin depender de mayúsculas y minúsculas", () => {
    expect(countInRange(`${SUFFIX.toLowerCase()}:9\n`, SUFFIX)).toBe(9);
  });

  it("sin coincidencias da «not-found»", async () => {
    const { fetch } = fakeFetch(`${fakeSuffix(1)}:10\r\n${fakeSuffix(2)}:1\r\n`);
    expect((await checkBreaches(TEST_PASSWORD, { fetch })).kind).toBe("not-found");
  });

  it("una respuesta con formato extraño no se interpreta: «no se ha podido comprobar»", async () => {
    const { fetch } = fakeFetch("<html>Error</html>");
    expect((await checkBreaches(TEST_PASSWORD, { fetch })).kind).toBe("unavailable");
    expect(countInRange(`${SUFFIX}:abc`, SUFFIX)).toBeNull();
  });
});

describe("petición real sin salir a internet", () => {
  it("el fetch de Node acepta las opciones de la petición y lee la respuesta (servidor local)", async () => {
    let seen: { url?: string; padding?: string | string[]; agent?: string } = {};
    const server = createServer((req, res) => {
      seen = { url: req.url, padding: req.headers["add-padding"], agent: req.headers["user-agent"] };
      res.end(`${fakeSuffix(1)}:0\r\n${SUFFIX}:5\r\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      // Mismas opciones que en la app; solo cambia el servidor (local en vez de api.pwnedpasswords.com).
      const fetch: RangeFetch = (url, init) => globalThis.fetch(url.replace(PWNED_RANGE_URL, `http://127.0.0.1:${port}/range/`), init);
      const r = await checkBreaches(TEST_PASSWORD, { fetch });
      expect(r.kind === "pwned" && r.count).toBe(5);
      expect(seen).toEqual({ url: `/range/${PREFIX}`, padding: "true", agent: USER_AGENT });
    } finally {
      server.close();
    }
  });
});

describe("fallos", () => {
  it("un error de red es «no se ha podido comprobar»", async () => {
    const fetch: RangeFetch = async () => {
      throw new TypeError("fetch failed");
    };
    const r = await checkBreaches(TEST_PASSWORD, { fetch, now: FIXED_NOW });
    expect(r).toEqual({ kind: "unavailable", checkedAt: "2026-11-28T10:00:00.000Z", source: expect.any(String) });
  });

  it("un tiempo de espera agotado es «no se ha podido comprobar»", async () => {
    const fetch: RangeFetch = (_url, init) =>
      new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    const r = await checkBreaches(TEST_PASSWORD, { fetch, timeoutMs: 20 });
    expect(r.kind).toBe("unavailable");
  });

  it("una respuesta de error del servicio es «no se ha podido comprobar»", async () => {
    const { fetch } = fakeFetch("", 503);
    expect((await checkBreaches(TEST_PASSWORD, { fetch })).kind).toBe("unavailable");
  });

  it("una respuesta vacía no es «sin coincidencias», sino «no se ha podido comprobar»", async () => {
    for (const body of ["", "\r\n", "   "]) {
      const { fetch } = fakeFetch(body);
      expect((await checkBreaches(TEST_PASSWORD, { fetch })).kind).toBe("unavailable");
    }
    expect(countInRange("", SUFFIX)).toBeNull();
  });

  it("deja de leer una respuesta demasiado grande", async () => {
    const line = new TextEncoder().encode(`${fakeSuffix(1)}:1\r\n`);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        if (sent > 100_000) controller.close();
        else controller.enqueue(line);
      },
    });
    const fetch: RangeFetch = async () => ({ ok: true, status: 200, body, text: async () => "" });
    expect((await checkBreaches(TEST_PASSWORD, { fetch })).kind).toBe("unavailable");
    expect(sent).toBeLessThan(20_000); // unos 512 KB, no los 4 MB enteros
  });

  it("una contraseña demasiado larga lo dice, sin hacer ninguna petición", async () => {
    const { fetch, calls } = fakeFetch("");
    const r = await checkBreaches("x".repeat(300), { fetch });
    expect(r.kind === "invalid" && r.message).toMatch(/demasiado larga/);
    expect(calls).toHaveLength(0);
  });

  it("sin contraseña no se hace ninguna petición", async () => {
    const { fetch, calls } = fakeFetch("");
    expect((await checkBreaches("", { fetch })).kind).toBe("invalid");
    expect((await checkBreaches(42, { fetch })).kind).toBe("invalid");
    expect((await checkBreaches("x".repeat(300), { fetch })).kind).toBe("invalid");
    expect(calls).toHaveLength(0);
  });
});

describe("interfaz (sin React)", () => {
  const ok = (kind: "not-common" | "not-found"): PasswordCheck => ({ kind, checkedAt: "2026-11-28T10:00:00.000Z", source: "prueba" });

  it("solo consulta filtraciones si se ha pedido, y siempre después de la lista local", async () => {
    const order: string[] = [];
    const bridge = {
      checkPasswordLocal: async () => (order.push("local"), ok("not-common")),
      checkPasswordBreaches: async () => (order.push("online"), ok("not-found")),
    };
    expect((await runReview(bridge, TEST_PASSWORD, false)).map((r) => r.kind)).toEqual(["not-common"]);
    expect(order).toEqual(["local"]);
    expect((await runReview(bridge, TEST_PASSWORD, true)).map((r) => r.kind)).toEqual(["not-common", "not-found"]);
    expect(order).toEqual(["local", "local", "online"]);
  });

  it("si el puente falla, el resultado es «no se ha podido comprobar» (no se queda esperando)", async () => {
    const bridge = {
      checkPasswordLocal: async () => {
        throw new Error("Origen no permitido.");
      },
      checkPasswordBreaches: async () => {
        throw new Error("fallo");
      },
    };
    expect((await runReview(bridge, TEST_PASSWORD, true)).map((r) => r.kind)).toEqual(["unavailable", "unavailable"]);
  });

  it("descarta el resultado de una contraseña anterior", () => {
    const runs = latestOnly();
    const first = runs.start();
    const second = runs.start();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
    runs.cancel(); // la contraseña cambia
    expect(second()).toBe(false);
  });
});

describe("lista local", () => {
  it.each(["123456", "password", "Password123!", "P4ssw0rd", "qwerty123", "abc123", "aaaaaaaa", "holahola", "Barcelona2024", "teamo1234", "contraseña", "987654321", "Legado2026"])(
    "«%s» es común",
    (pw) => expect(isCommonPassword(pw)).toBe(true),
  );

  it.each(["tortuga-verde-lee-despacio", "cuaderno-de-prueba-para-vitest", "Mi gato duerme en la caja azul"])("«%s» no está en la lista", (pw) =>
    expect(isCommonPassword(pw)).toBe(false),
  );

  it("da fecha y fuente", () => {
    expect(checkLocal("cuaderno-de-prueba-para-vitest", { now: FIXED_NOW })).toEqual({
      kind: "not-common",
      checkedAt: "2026-11-28T10:00:00.000Z",
      source: expect.stringContaining("Lista local"),
    });
  });
});
