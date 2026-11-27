// Bloqueo de la app: manual, por inactividad (acortada a 3 s con LEGADO_LOCK_SECONDS, solo en desarrollo) y cierre de
// sesión tras 5 contraseñas incorrectas. Mientras está bloqueada, la información no está en la página.
// Uso: pnpm run test:e2e:bloqueo  (base de datos propia «legado_e2e_bloqueo»; ventana fuera de la vista)
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, startBackend, stopBackend } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-bloqueo-"));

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

const env = freshTestDatabase("legado_e2e_bloqueo");
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const backend = await startBackend(port, env);
const email = `bloqueo-${Date.now()}@e2e.legado.test`;
const password = "clave-de-prueba-del-bloqueo";
await fetch(`${url}/api/v1/auth/register/`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, display_name: "Persona Bloqueo", password }),
});

const app = await electron.launch({
  executablePath: require("electron"),
  args: [desktopDir],
  env: {
    ...process.env,
    LEGADO_BACKEND_URL: url,
    LEGADO_USER_DATA_DIR: userData,
    LEGADO_LOCK_SECONDS: "3",
    LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1",
  },
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
page.setDefaultTimeout(10_000);

async function login() {
  await page.getByLabel(/^Correo electrónico/).fill(email);
  await page.getByLabel(/^Contraseña/).fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByRole("heading", { name: "Mi legado", level: 1 }).waitFor();
}

try {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 20_000 });
  await login();

  await step("«Bloquear ahora» oculta la información y la contraseña correcta la devuelve", async () => {
    await page.getByRole("button", { name: "Bloquear ahora" }).click();
    await page.getByRole("heading", { name: "La app está bloqueada" }).waitFor();
    assert.equal(await page.locator("nav.sidebar").count(), 0, "el menú y el contenido no están en la página");
    assert.equal(await page.getByTestId("guide").count(), 0);
    assert.match(await page.getByTestId("lock-screen").innerText(), new RegExp(email));
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await page.getByRole("heading", { name: "Mi legado", level: 1 }).waitFor();
  });

  await step("tras 3 s sin usarla (en la prueba) se bloquea sola", async () => {
    await page.getByRole("heading", { name: "La app está bloqueada" }).waitFor({ timeout: 12_000 });
    assert.match(await page.locator("main").innerText(), /tras un rato sin usarla/);
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await page.getByRole("heading", { name: "Mi legado", level: 1 }).waitFor();
  });

  await step("una contraseña incorrecta avisa de los intentos que quedan; 5 cierran la sesión", async () => {
    await page.getByRole("button", { name: "Bloquear ahora" }).click();
    for (let i = 1; i <= 4; i++) {
      await page.getByLabel(/^Contraseña/).fill(`incorrecta-${i}`);
      await page.getByRole("button", { name: "Desbloquear" }).click();
      await page.getByText(`Te quedan ${5 - i} intentos`).waitFor();
    }
    await page.getByLabel(/^Contraseña/).fill("incorrecta-5");
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    // La sesión se ha revocado en el servidor: hay que volver a entrar
    await login();
  });

  await step("el bloqueo no deja datos en la página ni en el título de la ventana", async () => {
    await page.getByRole("button", { name: "Bloquear ahora" }).click();
    await page.getByRole("heading", { name: "La app está bloqueada" }).waitFor();
    const html = await page.content();
    assert.doesNotMatch(html, /Todavía no has añadido nada|Hola, |pasos completados|Personas de confianza/);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), "Legado Digital");
  });
} finally {
  await app.close();
  await stopBackend(backend);
}

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas.`);
process.exit(failed ? 1 : 0);
