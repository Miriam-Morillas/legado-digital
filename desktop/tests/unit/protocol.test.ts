import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { isTrustedSender, RENDERER_CSP, resolveAppFile } from "../../src/main/protocol";
import { IPC } from "../../src/shared/types";

const ROOT = path.resolve("/opt/legado/dist");

describe("resolveAppFile", () => {
  it("sirve index.html por defecto y los recursos de la carpeta", () => {
    expect(resolveAppFile(ROOT, "app://legado/")).toEqual({ file: path.join(ROOT, "index.html"), contentType: "text/html; charset=utf-8" });
    expect(resolveAppFile(ROOT, "app://legado/assets/a.js")?.file).toBe(path.join(ROOT, "assets", "a.js"));
  });

  it.each([
    "app://legado/assets/..%2f..%2fx.js",
    "app://legado/a%5c..%5cb.js",
    "app://legado/a%00.js",
    "app://otro/index.html",
    "https://legado/index.html",
    "app://legado/script.sh",
    "app://legado/%E0%A4%A",
  ])("rechaza %s", (url) => {
    expect(resolveAppFile(ROOT, url)).toBeNull();
  });
});

it.each([
  "app://legado/../secreto.html",
  "app://legado/%2e%2e/%2e%2e/etc/passwd.json",
  "app://legado/assets/../../../x.js",
])("las rutas con .. no salen de la carpeta: %s", (url) => {
  const resolved = resolveAppFile(ROOT, url);
  if (resolved) expect(resolved.file.startsWith(ROOT + path.sep)).toBe(true);
});

describe("isTrustedSender", () => {
  it("solo acepta la propia app", () => {
    expect(isTrustedSender("app://legado/index.html")).toBe(true);
    expect(isTrustedSender("app://otro/index.html")).toBe(false);
    expect(isTrustedSender("https://legado/index.html")).toBe(false);
    expect(isTrustedSender("file:///index.html")).toBe(false);
    expect(isTrustedSender(undefined)).toBe(false);
  });
});

describe("CSP y preload", () => {
  it("la interfaz no puede conectar con la red ni ejecutar código en línea", () => {
    expect(RENDERER_CSP).toContain("connect-src 'none'");
    expect(RENDERER_CSP).toContain("script-src 'self'");
    expect(RENDERER_CSP).not.toContain("unsafe");
  });

  it("los canales del preload coinciden con los del proceso principal", () => {
    const preload = readFileSync(path.resolve("src/preload/preload.ts"), "utf8");
    for (const channel of Object.values(IPC)) expect(preload).toContain(`"${channel}"`);
    // Solo peticiones-respuesta (invoke): ni send, ni on, ni acceso directo a ipcRenderer desde la interfaz.
    expect(preload.match(/ipcRenderer\.\w+/g)).toEqual(["ipcRenderer.invoke"]);
  });
});
