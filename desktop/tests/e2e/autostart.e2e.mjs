// Arranque automático del servidor local (Windows): con el puerto 8000 libre, la app arranca el servidor del proyecto
// sin ventana, se conecta sola y, al cerrarse, lo para. Usa el script real (versión real, base legado_real).
// Uso: pnpm run test:e2e:arranque
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const backendDir = path.resolve(desktopDir, "../backend");
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-arranque-"));
const HEALTH = "http://127.0.0.1:8000/api/v1/health/";

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(["ok", name]);
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push(["FALLO", name]);
    console.log(`FALLO ${name}\n      ${String(error.message).split("\n").join("\n      ")}`);
  }
}
const up = async () => {
  try {
    return (await fetch(HEALTH, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
};
const runservers = () =>
  execFileSync("powershell", ["-NoProfile", "-Command", "@(Get-CimInstance Win32_Process -Filter \"Name = 'python.exe'\" | Where-Object { $_.CommandLine -like '*runserver 127.0.0.1:8000*' }).Count"], { encoding: "utf8" }).trim();

if (process.platform !== "win32") {
  console.log("Solo en Windows.");
  process.exit(0);
}
if (await up()) {
  console.log("Ya hay un servidor en el puerto 8000: ciérralo antes de esta prueba (la app no toca servidores ajenos).");
  process.exit(1);
}

const env = { ...process.env, LEGADO_USER_DATA_DIR: userData, LEGADO_LOCAL_SERVER_DIR: backendDir, LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1" };
delete env.LEGADO_BACKEND_URL;
const t0 = Date.now();
const app = await electron.launch({ executablePath: require("electron"), args: [desktopDir], env });
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");

try {
  await step("sin servidor, la app explica que lo está arrancando", async () => {
    await page.getByRole("heading", { name: "Arrancando el servidor…" }).waitFor({ timeout: 15_000 });
    assert.equal(await page.getByText("Demo · datos ficticios").count(), 0, "mientras conecta no se presenta como demo");
  });

  await step("el servidor arranca solo y la app se conecta sin hacer nada", async () => {
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 90_000 });
    console.log(`      (lista para entrar en ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    assert.equal(await up(), true);
    const health = await (await fetch(HEALTH)).json();
    assert.equal(health.mode, "real", "es la versión real (base de datos propia)");
  });
} finally {
  await app.close();
}

await step("al cerrar la app, el servidor que arrancó se para", async () => {
  for (let i = 0; i < 20 && (await up()); i++) await new Promise((r) => setTimeout(r, 500));
  assert.equal(await up(), false);
  assert.equal(runservers(), "0", "no queda ningún proceso del servidor");
});

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas.`);
process.exit(failed ? 1 : 0);
