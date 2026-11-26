import path from "node:path";
import { describe, expect, it } from "vitest";

import { localServerScript, SCRIPT_NAME } from "../../src/main/localServer";

const docs = path.join("C:", "Users", "Persona", "Documents");
const expected = path.join(docs, "legado-digital", "backend", SCRIPT_NAME);
const base = { platform: "win32" as NodeJS.Platform, backendUrlEnv: undefined, explicitDir: undefined, documentsDir: docs, backgroundTests: false };

describe("arranque automático del servidor local", () => {
  it("en Windows, si existe la instalación del proyecto en Documentos, usa su script", () => {
    expect(localServerScript({ ...base, exists: (p) => p === expected })).toBe(expected);
  });

  it("sin la instalación del proyecto no arranca nada", () => {
    expect(localServerScript({ ...base, exists: () => false })).toBeNull();
  });

  it("si se ha configurado otra dirección de servidor, no es asunto de la app", () => {
    expect(localServerScript({ ...base, backendUrlEnv: "https://legado.example.test", exists: () => true })).toBeNull();
  });

  it("fuera de Windows no arranca nada (en Linux, el servidor va con Docker)", () => {
    expect(localServerScript({ ...base, platform: "linux", exists: () => true })).toBeNull();
  });

  it("en las pruebas en segundo plano no arranca nada salvo con una carpeta explícita", () => {
    expect(localServerScript({ ...base, backgroundTests: true, exists: () => true })).toBeNull();
    const dir = path.join("D:", "proyecto", "backend");
    expect(localServerScript({ ...base, backgroundTests: true, explicitDir: dir, exists: () => true })).toBe(path.join(path.resolve(dir), SCRIPT_NAME));
  });

  it("solo busca su propio script, nunca otro archivo", () => {
    const seen: string[] = [];
    localServerScript({ ...base, exists: (p) => (seen.push(p), false) });
    expect(seen).toEqual([expected]);
  });
});
