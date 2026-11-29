import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { apiRequest, sessionCookieFrom, toApiError } from "../../src/main/api";
import { Session } from "../../src/main/session";
import { safeStorageBox, TokenStore, type SecretBox } from "../../src/main/tokenStore";
import {
  documentMeta,
  inventoryChanges,
  inventoryQuery,
  InvalidInput,
  invitationCode,
  packageChanges,
  personChanges,
  positiveId,
} from "../../src/main/validate";
import { IPC } from "../../src/shared/types";

const URL_A = "http://127.0.0.1:8000";

/** Doble del almacén del sistema: «cifra» invirtiendo y marcando, para comprobar que nada queda en claro. */
function fakeBox(secure = true): SecretBox {
  return {
    isSecure: () => secure,
    encrypt: (s) => Buffer.from("ENC:" + [...s].reverse().join("")),
    decrypt: (b) => {
      const text = b.toString();
      if (!text.startsWith("ENC:")) throw new Error("no cifrado");
      return [...text.slice(4)].reverse().join("");
    },
  };
}

function tmpFile() {
  return path.join(mkdtempSync(path.join(tmpdir(), "legado-")), "session.bin");
}

describe("TokenStore", () => {
  it("guarda cifrado, nunca en claro, y lo recupera tras «reiniciar»", () => {
    const file = tmpFile();
    expect(new TokenStore(file, fakeBox()).save(URL_A, "ld_secreto123")).toBe("secure");
    expect(readFileSync(file).toString()).not.toContain("ld_secreto123");
    expect(new TokenStore(file, fakeBox()).load(URL_A)).toBe("ld_secreto123");
  });

  it("sin almacén seguro no escribe nada en disco y solo recuerda en memoria", () => {
    const file = tmpFile();
    const store = new TokenStore(file, fakeBox(false));
    expect(store.persistence).toBe("memory_only");
    expect(store.save(URL_A, "ld_secreto123")).toBe("memory_only");
    expect(existsSync(file)).toBe(false);
    expect(store.load(URL_A)).toBe("ld_secreto123");
    expect(new TokenStore(file, fakeBox(false)).load(URL_A)).toBeNull();
  });

  it("no entrega el token a otro servidor y lo descarta", () => {
    const file = tmpFile();
    new TokenStore(file, fakeBox()).save(URL_A, "ld_secreto123");
    expect(new TokenStore(file, fakeBox()).load("https://otro.example.test")).toBeNull();
    expect(existsSync(file)).toBe(false);
  });

  it("descarta un archivo dañado o manipulado", () => {
    const file = tmpFile();
    writeFileSync(file, "no es nada cifrado");
    expect(new TokenStore(file, fakeBox()).load(URL_A)).toBeNull();
    expect(existsSync(file)).toBe(false);
  });

  it("clear borra memoria y archivo", () => {
    const file = tmpFile();
    const store = new TokenStore(file, fakeBox());
    store.save(URL_A, "ld_x");
    store.clear();
    expect(store.load(URL_A)).toBeNull();
    expect(existsSync(file)).toBe(false);
  });
});

describe("safeStorageBox", () => {
  const base = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() };
  it("en Linux, el modo basic_text no cuenta como seguro", () => {
    expect(safeStorageBox({ ...base, getSelectedStorageBackend: () => "basic_text" }, "linux").isSecure()).toBe(false);
    expect(safeStorageBox({ ...base, getSelectedStorageBackend: () => "gnome_libsecret" }, "linux").isSecure()).toBe(true);
  });
  it("en Windows depende de que el cifrado esté disponible (DPAPI)", () => {
    expect(safeStorageBox(base, "win32").isSecure()).toBe(true);
    expect(safeStorageBox({ ...base, isEncryptionAvailable: () => false }, "win32").isSecure()).toBe(false);
  });
});

describe("apiRequest", () => {
  const ok = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  /** Respuesta falsa con Set-Cookie (un Response real no deja ponerla: es una cabecera prohibida). */
  const withCookie = (body: unknown, setCookie: string, status = 200) =>
    ({
      status,
      ok: status < 400,
      headers: {
        get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : h.toLowerCase() === "set-cookie" ? setCookie : null),
        getSetCookie: () => [setCookie],
      },
      text: async () => JSON.stringify(body),
    }) as unknown as Response;

  it("envía la sesión en la cabecera Cookie, sin Authorization ni redirecciones (manual de login)", async () => {
    const fetch = vi.fn(async () => ok({ a: 1 }));
    const r = await apiRequest(URL_A, { method: "GET", path: "/api/v1/auth/me/", token: "tok_sesion" }, { fetch });
    expect(r).toEqual({ ok: true, data: { a: 1 } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_A + "/api/v1/auth/me/");
    const headers = init.headers as Record<string, string>;
    expect(headers.Cookie).toBe("session=tok_sesion");
    expect(headers.Authorization).toBeUndefined();
    expect(init.redirect).toBe("error");
  });

  it("lee la cookie de sesión que pone el servidor y detecta cuándo la borra", async () => {
    const seen: (string | null)[] = [];
    const onSessionCookie = (t: string | null) => seen.push(t);
    const set = withCookie({ user: { id: 1 } }, "__Host-session=nuevo_token; expires=Wed, 01 Jan 2099 00:00:00 GMT; HttpOnly; Path=/; SameSite=Lax; Secure");
    await apiRequest(URL_A, { method: "POST", path: "/api/v1/auth/login/", body: {}, onSessionCookie }, { fetch: async () => set });
    const cleared = withCookie({}, 'session=""; expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Path=/; SameSite=Lax');
    await apiRequest(URL_A, { method: "POST", path: "/api/v1/auth/logout/", body: {}, onSessionCookie }, { fetch: async () => cleared });
    expect(seen).toEqual(["nuevo_token", null]);
    expect(sessionCookieFrom(withCookie({}, "otra=1; Path=/"))).toBeUndefined();
  });

  it("rechaza rutas fuera de la API sin llamar al servidor", async () => {
    const fetch = vi.fn();
    const r = await apiRequest(URL_A, { method: "GET", path: "/admin/" }, { fetch });
    expect(r.ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("traduce errores de red y de tiempo", async () => {
    const network = await apiRequest(URL_A, { method: "GET", path: "/api/v1/x/" }, { fetch: async () => Promise.reject(new TypeError("x")) });
    expect(!network.ok && network.error.kind).toBe("network");
    const timeout = await apiRequest(
      URL_A,
      { method: "GET", path: "/api/v1/x/" },
      { fetch: async () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" })) },
    );
    expect(!timeout.ok && timeout.error.kind).toBe("timeout");
  });

  it("204 es correcto sin cuerpo", async () => {
    const r = await apiRequest(URL_A, { method: "POST", path: "/api/v1/auth/logout/" }, { fetch: async () => new Response(null, { status: 204 }) });
    expect(r).toEqual({ ok: true, data: null });
  });

  it.each([
    [400, { name: ["Escribe un nombre."], error: "x" }, "validation"],
    [401, { detail: "x" }, "unauthorized"],
    [403, { detail: "Solo titulares." }, "forbidden"],
    [404, {}, "not_found"],
    [409, { detail: "Ya ha aceptado." }, "conflict"],
    [429, {}, "throttled"],
    [500, {}, "server"],
  ])("HTTP %i → %s", (status, body, kind) => {
    expect(toApiError(status, body).kind).toBe(kind);
  });

  it("conserva los errores por campo", () => {
    expect(toApiError(400, { name: ["Escribe un nombre."], detail: undefined }).fields).toEqual({ name: ["Escribe un nombre."] });
    expect(toApiError(400, { error: "invalid_credentials", detail: "Correo o contraseña incorrectos." })).toEqual({
      kind: "validation",
      message: "Correo o contraseña incorrectos.",
    });
  });
});

describe("validación de lo que llega por IPC", () => {
  it("solo deja pasar campos conocidos y valores de la lista cerrada", () => {
    expect(inventoryChanges({ name: " A ", category: "correo", owner: 7, extra: "x" }, { partial: false })).toEqual({ name: "A", category: "correo" });
    expect(() => inventoryChanges({ name: "A", category: "inventada" }, { partial: false })).toThrow(InvalidInput);
    expect(() => inventoryChanges({ name: "A", category: "correo", action: "borrar" }, { partial: false })).toThrow(InvalidInput);
    expect(() => inventoryChanges({ category: "correo" }, { partial: false })).toThrow(InvalidInput);
    expect(() => inventoryChanges({ name: "x".repeat(121), category: "correo" }, { partial: false })).toThrow(InvalidInput);
    expect(() => inventoryChanges({ last_reviewed_on: "ayer" }, { partial: true })).toThrow(InvalidInput);
    expect(inventoryChanges({ last_reviewed_on: "" }, { partial: true })).toEqual({ last_reviewed_on: null });
    expect(() => inventoryChanges("texto", { partial: true })).toThrow(InvalidInput);
  });

  it("los identificadores son enteros positivos", () => {
    expect(positiveId(3)).toBe(3);
    for (const bad of [0, -1, 1.5, "3", "1/../../admin", null, Number.MAX_VALUE]) expect(() => positiveId(bad)).toThrow(InvalidInput);
  });

  it("persona de confianza: el estado y el vínculo no se pueden mandar desde la interfaz", () => {
    expect(personChanges({ name: " Luis ", email: "l@x.test", status: "aceptada", linked_user: 3, can_receive: true }, { partial: false })).toEqual({
      name: "Luis",
      email: "l@x.test",
      can_receive: true,
    });
    expect(() => personChanges({ name: "Luis" }, { partial: false })).toThrow(InvalidInput);
    expect(() => personChanges({ can_receive: "sí" }, { partial: true })).toThrow(InvalidInput);
    expect(() => personChanges({ relationship: "x".repeat(81) }, { partial: true })).toThrow(InvalidInput);
  });

  it("paquete: solo título, destinatario, mensaje y listas de ids positivos", () => {
    expect(packageChanges({ title: " P ", recipient: 3, message: " hola ", documents: [1, 2], owner: 9 }, { partial: false })).toEqual({
      title: "P",
      recipient: 3,
      message: " hola ",
      documents: [1, 2],
    });
    expect(packageChanges({ recipient: null }, { partial: true })).toEqual({ recipient: null });
    expect(() => packageChanges({ message: "x" }, { partial: false })).toThrow(InvalidInput);
    expect(() => packageChanges({ documents: ["1"] }, { partial: true })).toThrow(InvalidInput);
    expect(() => packageChanges({ documents: Array.from({ length: 101 }, (_, i) => i + 1) }, { partial: true })).toThrow(InvalidInput);
    expect(() => packageChanges({ recipient: -1 }, { partial: true })).toThrow(InvalidInput);
    expect(() => packageChanges({ message: "x".repeat(10_001) }, { partial: true })).toThrow(InvalidInput);
  });

  it("código de invitación: solo letras, números, guiones y espacios", () => {
    expect(invitationCode(" abcd-EFGH jkmn ")).toBe("abcd-EFGH jkmn");
    for (const bad of ["", "abc/../x", "<script>", "x".repeat(41), 123]) expect(() => invitationCode(bad)).toThrow(InvalidInput);
  });

  it("solo los filtros de lista cerrada viajan al servidor; el texto de búsqueda no", () => {
    expect(inventoryQuery({ q: " banco santander ", category: "correo", action: "conservar" })).toBe("?category=correo&action=conservar");
    expect(inventoryQuery({ category: "../../x", action: 5 })).toBe("");
    expect(inventoryQuery(null)).toBe("");
  });
});

describe("Session", () => {
  function setup(responses: Record<string, unknown>) {
    const store = new TokenStore(tmpFile(), fakeBox());
    const calls: { method?: string; path: string; token?: string | null; body?: unknown }[] = [];
    // Una respuesta puede llevar `cookie`: simula la cookie de sesión que pondría el servidor.
    const request = vi.fn(async (_base: string, opts: { method?: string; path: string; token?: string | null; body?: unknown; onSessionCookie?: (t: string | null) => void }) => {
      const { onSessionCookie: _cb, ...recorded } = opts;
      calls.push(recorded);
      const raw = responses[opts.path];
      const r = (typeof raw === "function" ? (raw as () => unknown)() : raw) as { cookie?: string | null } | undefined;
      if (r && "cookie" in r) {
        opts.onSessionCookie?.(r.cookie ?? null);
        const { cookie: _cookie, ...rest } = r;
        return rest as never;
      }
      return r as never;
    });
    return { store, calls, session: new Session(URL_A, store, request as never) };
  }
  const user = { id: 1, email: "ana@prueba.test", display_name: "Ana", role: "titular" };

  it("al entrar guarda la cookie de sesión cifrada y no la devuelve a la interfaz", async () => {
    const { session, store } = setup({ "/api/v1/auth/login/": { ok: true, data: { user }, cookie: "ld_tok" } });
    const r = await session.login("ana@prueba.test", "clave-larga-de-prueba");
    expect(r).toEqual({ ok: true, data: user });
    expect(JSON.stringify(r)).not.toContain("ld_tok");
    expect(store.load(URL_A)).toBe("ld_tok");
  });

  it("rota la sesión: al entrar envía la cookie anterior para que el servidor la invalide", async () => {
    const { session, store, calls } = setup({ "/api/v1/auth/login/": { ok: true, data: { user }, cookie: "nueva" } });
    store.save(URL_A, "anterior");
    await session.login("ana@prueba.test", "clave-larga-de-prueba");
    expect(calls[0].token).toBe("anterior");
    expect(store.load(URL_A)).toBe("nueva");
  });

  it("sin cookie en la respuesta, no da la sesión por abierta", async () => {
    const { session, store } = setup({ "/api/v1/auth/login/": { ok: true, data: { user } } });
    const r = await session.login("ana@prueba.test", "clave-larga-de-prueba");
    expect(r.ok).toBe(false);
    expect(store.load(URL_A)).toBeNull();
  });

  it("con verificación en dos pasos, el reto se queda en el proceso principal y el segundo paso lo usa", async () => {
    const { session, store, calls } = setup({
      "/api/v1/auth/login/": { ok: true, data: { mfa_required: true, challenge: "reto-firmado-secreto" } },
      "/api/v1/auth/login/mfa/": { ok: true, data: { user }, cookie: "ld_tok2" },
    });
    const first = await session.login("ana@prueba.test", "clave-larga-de-prueba");
    expect(first).toEqual({ ok: true, data: { mfaRequired: true } });
    expect(JSON.stringify(first)).not.toContain("reto-firmado-secreto");
    expect(store.load(URL_A)).toBeNull(); // todavía no hay sesión
    const second = await session.loginMfa("123456");
    expect(second).toEqual({ ok: true, data: user });
    expect(calls.at(-1)).toMatchObject({ path: "/api/v1/auth/login/mfa/", body: { challenge: "reto-firmado-secreto", code: "123456" } });
    expect(store.load(URL_A)).toBe("ld_tok2");
    // El reto no se reutiliza después de entrar
    const again = await session.loginMfa("654321");
    expect(again.ok).toBe(false);
  });

  it("sin un primer paso válido, el segundo no llama al servidor", async () => {
    const { session, calls } = setup({});
    const r = await session.loginMfa("123456");
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("un 401 borra la sesión guardada", async () => {
    const { session, store } = setup({ "/api/v1/auth/me/": { ok: false, error: { kind: "unauthorized", message: "x" } } });
    store.save(URL_A, "ld_viejo");
    expect(await session.authState()).toEqual({ state: "signed_out", persistence: "secure" });
    expect(store.load(URL_A)).toBeNull();
  });

  it("sin red no borra la sesión: queda sin verificar", async () => {
    const { session, store } = setup({ "/api/v1/auth/me/": { ok: false, error: { kind: "network", message: "sin red" } } });
    store.save(URL_A, "ld_tok");
    expect((await session.authState()).state).toBe("unverified");
    expect(store.load(URL_A)).toBe("ld_tok");
  });

  it("cerrar sesión revoca en el servidor y borra en el equipo aunque el servidor no responda", async () => {
    const { session, store, calls } = setup({ "/api/v1/auth/logout/": { ok: false, error: { kind: "network", message: "x" } } });
    store.save(URL_A, "ld_tok");
    const r = await session.logout();
    expect(calls[0]).toMatchObject({ path: "/api/v1/auth/logout/", token: "ld_tok" });
    expect(store.load(URL_A)).toBeNull();
    expect(r.ok).toBe(false);
  });

  it("cerrar todas las sesiones borra el token solo si el servidor lo confirma", async () => {
    const sinRed = setup({ "/api/v1/auth/logout-all/": { ok: false, error: { kind: "network", message: "x" } } });
    sinRed.store.save(URL_A, "ld_tok");
    expect((await sinRed.session.logoutAll()).ok).toBe(false);
    expect(sinRed.store.load(URL_A)).toBe("ld_tok"); // las demás siguen abiertas: no se finge que se han cerrado

    const conRed = setup({ "/api/v1/auth/logout-all/": { ok: true, data: null } });
    conRed.store.save(URL_A, "ld_tok");
    expect(await conRed.session.logoutAll()).toEqual({ ok: true, data: null });
    expect(conRed.store.load(URL_A)).toBeNull();
  });

  it("cambiar la contraseña envía la actual y la nueva sin recortar espacios y no toca el token", async () => {
    const { session, store, calls } = setup({ "/api/v1/auth/password/": { ok: true, data: { detail: "Contraseña cambiada." } } });
    store.save(URL_A, "ld_tok");
    expect(await session.changePassword(" actual ", "nueva-clave-larga ")).toEqual({ ok: true, data: "Contraseña cambiada." });
    expect(calls[0]).toMatchObject({ path: "/api/v1/auth/password/", body: { current_password: " actual ", new_password: "nueva-clave-larga " } });
    expect(store.load(URL_A)).toBe("ld_tok");
    expect(!(await session.changePassword("", "x")).ok).toBe(true); // vacío: no sale del equipo
    expect(calls).toHaveLength(1);
  });

  it("el nombre visible se limita a 80 caracteres y no puede ir vacío", async () => {
    const { session, store, calls } = setup({ "/api/v1/auth/me/": { ok: true, data: { user, expiry: "x", sessions: 1 } } });
    store.save(URL_A, "ld_tok");
    expect((await session.updateDisplayName("   ")).ok).toBe(false);
    expect((await session.updateDisplayName("x".repeat(81))).ok).toBe(false);
    expect((await session.updateDisplayName(" Ana ")).ok).toBe(true);
    expect(calls).toEqual([expect.objectContaining({ method: "PATCH", body: { display_name: "Ana" } })]);
  });

  it("la búsqueda se hace en el equipo: no sale en la petición y filtra igual que el servidor", async () => {
    const items = [
      { id: 1, name: "Banco Ficticio", service_url: "https://banco.example.test/", instructions: "", responsible: "" },
      { id: 2, name: "Correo", service_url: "", instructions: "Avisar al BANCO", responsible: "" },
      { id: 3, name: "Fotos", service_url: "", instructions: "", responsible: "Luis" },
    ];
    const { session, store, calls } = setup({ "/api/v1/inventory/?category=correo": { ok: true, data: items } });
    store.save(URL_A, "ld_tok");
    const r = await session.listInventory({ q: "  banco ", category: "correo" });
    expect(calls[0].path).toBe("/api/v1/inventory/?category=correo");
    expect(JSON.stringify(calls)).not.toContain("banco");
    expect(r.ok && r.data.map((i) => i.id)).toEqual([1, 2]);
  });

  it("sin sesión no llama a la API con datos privados", async () => {
    const { session, calls } = setup({});
    const r = await session.listInventory({});
    expect(!r.ok && r.error.kind).toBe("unauthorized");
    expect(calls).toHaveLength(0);
  });

  it("datos no válidos se rechazan antes de salir del equipo", async () => {
    const { session, store, calls } = setup({});
    store.save(URL_A, "ld_tok");
    const r = await session.deleteInventory("1/../../auth/logout-all");
    expect(!r.ok && r.error.kind).toBe("invalid_input");
    expect(calls).toHaveLength(0);
  });
});

describe("documentos (archivos solo en el proceso principal)", () => {
  const doc = { id: 7, title: "Carta", description: "", original_name: "carta.txt", kind: "txt", kind_label: "TXT", size: 5, created_at: "", updated_at: "" };

  function setupFiles(pick: unknown, opts: { signedIn?: boolean } = {}) {
    const store = new TokenStore(tmpFile(), fakeBox());
    if (opts.signedIn !== false) store.save(URL_A, "ld_tok");
    const files = { pickFile: vi.fn(async () => pick as never), saveFile: vi.fn(async () => true) };
    const upload = vi.fn(async () => ({ ok: true as const, data: doc }));
    const download = vi.fn(async () => ({ ok: true as const, data: Buffer.from("hola!") }));
    const request = vi.fn(async () => ({ ok: true, data: doc }) as never);
    const session = new Session(URL_A, store, request as never, { files, upload: upload as never, download: download as never });
    return { session, files, upload, download, store };
  }

  it("cancelar el selector no sube nada", async () => {
    const { session, upload } = setupFiles(null);
    expect(await session.uploadDocument({ title: "x" })).toEqual({ ok: true, data: null });
    expect(upload).not.toHaveBeenCalled();
  });

  it("un archivo de más de 20 MB se rechaza sin enviarlo", async () => {
    const { session, upload, files } = setupFiles("too_large");
    const r = await session.uploadDocument({});
    expect(!r.ok && r.error.message).toContain("20 MB");
    expect(files.pickFile).toHaveBeenCalledWith(20 * 1024 * 1024);
    expect(upload).not.toHaveBeenCalled();
  });

  it("sin sesión no abre el selector de archivos", async () => {
    const { session, files } = setupFiles({ name: "a.txt", data: Buffer.from("a") }, { signedIn: false });
    const r = await session.uploadDocument({});
    expect(!r.ok && r.error.kind).toBe("unauthorized");
    expect(files.pickFile).not.toHaveBeenCalled();
  });

  it("sube con el token y devuelve solo los datos descriptivos", async () => {
    const { session, upload } = setupFiles({ name: "carta.txt", data: Buffer.from("hola!") });
    const r = await session.uploadDocument({ title: "Carta", description: "Para Luis" });
    expect(r).toEqual({ ok: true, data: doc });
    const [base, path, token, form] = upload.mock.calls[0] as unknown as [string, string, string, FormData];
    expect([base, path, token]).toEqual([URL_A, "/api/v1/documents/", "ld_tok"]);
    expect(form.get("title")).toBe("Carta");
    expect((form.get("file") as File).name).toBe("carta.txt");
  });

  it("descargar guarda los bytes con el nombre original y no los devuelve a la interfaz", async () => {
    const { session, files } = setupFiles(null);
    const r = await session.downloadDocument(7);
    expect(r).toEqual({ ok: true, data: { saved: true } });
    expect(files.saveFile).toHaveBeenCalledWith("carta.txt", Buffer.from("hola!"));
    expect(JSON.stringify(r)).not.toContain("hola");
  });

  it("plazo de comprobaciones: entero entre 1 y 365, sin llamar al servidor si no", async () => {
    const { session } = setupFiles(null);
    for (const bad of [0, 366, 2.5, "30", null]) {
      const r = await session.setCheckinInterval(bad);
      expect(!r.ok && r.error.kind).toBe("invalid_input");
    }
  });

  it("título y descripción acotados", () => {
    expect(documentMeta({ title: " Carta ", description: "x", kind: "pdf" }, { partial: true })).toEqual({ title: "Carta", description: "x" });
    expect(() => documentMeta({ title: "x".repeat(121) }, { partial: true })).toThrow(InvalidInput);
  });
});

describe("preload", () => {
  it("expone exactamente los canales de IPC declarados", () => {
    const source = readFileSync(path.join(__dirname, "../../src/preload/preload.ts"), "utf8");
    const used = [...source.matchAll(/call\("([^"]+)"\)/g)].map((m) => m[1]).sort();
    expect(used).toEqual(Object.values(IPC).sort());
  });
});
