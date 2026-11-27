// M03/M04: el instalador o ejecutable ya empaquetado abre su ventana y habla con el backend.
// Uso (Linux): xvfb-run -a node tests/e2e/packaged.e2e.mjs release/legado-digital-0.1.0-linux-x86_64.AppImage
// Uso (Windows, tras instalar): node tests/e2e/packaged.e2e.mjs "%LOCALAPPDATA%\Programs\Legado Digital\Legado Digital.exe"
// Los fusibles de Electron desactivan --inspect, así que no se usa Playwright _electron:
// se arranca el ejecutable con --remote-debugging-port (Chromium) y se conecta por CDP.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, startBackend, stopBackend } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const here = path.dirname(fileURLToPath(import.meta.url));
const executable = process.argv[2];
if (!executable) {
  console.error("Indica la ruta del ejecutable o del AppImage.");
  process.exit(2);
}
const shots = process.env.E2E_SCREENSHOTS ?? path.join(here, "output");
mkdirSync(shots, { recursive: true });

const backendPort = await freePort();
const cdpPort = await freePort();
const args = [`--remote-debugging-port=${cdpPort}`];
if (process.getuid?.() === 0) args.unshift("--no-sandbox"); // solo contenedores como root
const env = { ...process.env, LEGADO_BACKEND_URL: `http://127.0.0.1:${backendPort}` };
delete env.NODE_OPTIONS;
if (executable.endsWith(".AppImage")) env.APPIMAGE_EXTRACT_AND_RUN = "1"; // sin FUSE en contenedores

const app = spawn(path.resolve(executable), args, { env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
app.stdout.on("data", (d) => (log += d));
app.stderr.on("data", (d) => (log += d));

let browser;
let backend;
let exitCode = 1;
try {
  browser = await connect(cdpPort);
  const page = await findAppPage(browser);
  const kind = () => page.locator('[data-testid="backend-status"]').getAttribute("data-kind");
  const waitKind = (k) =>
    page.waitForFunction((x) => document.querySelector('[data-testid="backend-status"]')?.getAttribute("data-kind") === x, k, {
      timeout: 15_000,
    });

  assert.equal(await page.title(), "Legado Digital");
  await waitKind("unreachable");
  console.log("ok    abre su ventana y explica que no hay backend");

  backend = await startBackend(backendPort);
  // La app vuelve a comprobar sola cada 3 s: puede reconectarse antes de que pulsemos el botón.
  await page.getByRole("button", { name: "Reintentar ahora" }).click({ timeout: 5_000 }).catch(() => {});
  await waitKind("ok");
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 15_000 });
  await page.screenshot({ path: path.join(shots, "empaquetada-conectada.png") });
  console.log("ok    conecta con el backend y muestra el acceso");

  await stopBackend(backend);
  await page.getByRole("button", { name: "Comprobar ahora" }).click();
  await waitKind("unreachable");
  console.log(`ok    detecta la desconexión (estado: ${await kind()})`);

  const noNode = await page.evaluate(() => typeof globalThis.require === "undefined" && typeof globalThis.process === "undefined");
  assert.equal(noNode, true);
  console.log("ok    renderer sin Node");
  exitCode = 0;
} catch (error) {
  console.log(`FALLO ${error.message}\n--- registro de la app ---\n${log.slice(-3000)}`);
} finally {
  await browser?.close().catch(() => {});
  if (backend) await stopBackend(backend);
  app.kill("SIGTERM");
}
process.exit(exitCode);

async function connect(port) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (app.exitCode !== null) throw new Error(`La app se ha cerrado al arrancar (código ${app.exitCode}).`);
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("La app no ha abierto el puerto de depuración en 30 s.");
}

async function findAppPage(b) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    for (const context of b.contexts()) {
      const page = context.pages().find((p) => p.url().startsWith("app://legado/"));
      if (page) return page;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("No aparece la ventana de la app.");
}
