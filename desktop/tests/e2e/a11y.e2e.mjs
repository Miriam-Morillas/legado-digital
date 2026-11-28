// Pasada de calidad: auditoría automática de accesibilidad (axe-core, WCAG 2.2 A/AA) de todas las pantallas
// de la app, con cada tipo de cuenta de la demo. No sustituye una revisión con lector de pantalla.
// Uso: pnpm run test:e2e:accesibilidad  (base de datos propia «legado_e2e_accesibilidad»; ventana fuera de la vista)
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, manage, startBackend, stopBackend } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const axeSource = require("axe-core").source;
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-a11y-"));

const env = freshTestDatabase("legado_e2e_accesibilidad");
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const backend = await startBackend(port, env);
const password = "clave-ficticia-accesibilidad-larga";
manage(["seed_demo", "--reset-passwords"], { ...env, DEMO_PASSWORD: password });
manage(["sync_incibe", "--from-file", `ciudadania=${path.join(desktopDir, "tests", "e2e", "fixtures", "incibe-prueba.xml")}`], env);

const app = await electron.launch({
  executablePath: require("electron"),
  args: [desktopDir],
  env: { ...process.env, LEGADO_BACKEND_URL: url, LEGADO_USER_DATA_DIR: userData, LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1" },
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
page.setDefaultTimeout(8_000);

const found = new Map(); // regla → { impact, help, screens:Set, nodes:Set }
let screens = 0;

async function audit(screen) {
  await page.waitForTimeout(400); // que terminen las cargas («Cargando…»)
  const violations = await page.evaluate(async (src) => {
    if (!window.axe) (0, eval)(src);
    const r = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
      resultTypes: ["violations"],
    });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  }, axeSource);
  screens++;
  if (process.env.A11Y_SHOTS) {
    const name = `${String(screens).padStart(2, "0")}-${screen.normalize("NFD").replace(/[^\w]+/g, "-").replace(/-+/g, "-").slice(0, 60)}.png`;
    await page.screenshot({ path: path.join(process.env.A11Y_SHOTS, name), fullPage: true });
  }
  for (const v of violations) {
    const e = found.get(v.id) ?? { impact: v.impact, help: v.help, screens: new Set(), nodes: new Set() };
    e.screens.add(screen);
    v.nodes.forEach((n) => e.nodes.add(n));
    found.set(v.id, e);
  }
  console.log(`${violations.length ? "aviso" : "ok   "} ${screen}${violations.length ? " → " + violations.map((v) => v.id).join(", ") : ""}`);
}

async function auditForm(screen) {
  // Formularios que se abren con un botón «Añadir …», «Preparar …», «Invitar …»
  const add = page.locator("main").getByRole("button", { name: /^(Añadir|Preparar|Invitar|Nuevo|Nueva|Subir)/ }).first();
  if ((await add.count()) && (await add.isEnabled())) {
    await add.click();
    await audit(`${screen} · formulario`);
    await page.keyboard.press("Escape");
  }
}

async function visitAll(who) {
  const names = (await page.locator("nav.sidebar button").allInnerTexts())
    .map((t) => t.trim().split("\n")[0])
    .filter((n) => n && !/Cerrar sesi|Bloquear ahora/.test(n));
  if (!names.length) {
    // Revisora y aseguradora: una sola pantalla, sin apartados.
    await page.locator("main h1").first().waitFor();
    await audit(`${who} · pantalla principal`);
    await auditForm(`${who} · pantalla principal`);
  }
  for (const name of names) {
    await page.locator("nav.sidebar button", { hasText: name }).first().click();
    await page.locator("main h1").first().waitFor();
    await audit(`${who} · ${name}`);
    if (who.startsWith("Ana") && name === "Mi cuenta") {
      // Resultado de «Revisar una contraseña» (solo la lista local: sin conexión). Contraseña inventada y común a propósito.
      const tool = page.getByRole("form", { name: "Revisar una contraseña" });
      await tool.getByLabel(/^Contraseña que quieres revisar/).fill("Password123");
      await tool.getByRole("button", { name: "Revisar en este equipo" }).click();
      await tool.getByTestId("password-results").waitFor();
      await audit(`${who} · ${name} · revisar una contraseña`);
      await tool.getByLabel(/^Contraseña que quieres revisar/).fill("");
    }
    const shots = { "Mi legado": "a11y-mi-legado-guia.png", "Necesito orientación": "a11y-orientacion.png", "Avisos de seguridad": "a11y-avisos.png" };
    if (who.startsWith("Ana") && shots[name]) {
      if (name === "Necesito orientación") {
        await page.getByTestId("guidance-step").getByRole("button", { name: "Acaba de fallecer alguien: por dónde empezar" }).click();
        await audit(`${who} · ${name} · plan de primeros pasos`);
      }
      await page.screenshot({ path: path.join(desktopDir, "tests", "e2e", "output", shots[name]), fullPage: true });
    }
    await auditForm(`${who} · ${name}`);
    const tabs = (await page.locator("main nav.tabs button").allInnerTexts()).map((t) => t.trim());
    for (const tab of tabs.slice(1)) {
      await page.locator("main nav.tabs button", { hasText: tab }).first().click();
      await page.locator("main h1").first().waitFor();
      await audit(`${who} · ${name} · ${tab}`);
      await auditForm(`${who} · ${name} · ${tab}`);
    }
  }
}

async function login(email) {
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: false }).first().fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.locator("nav.sidebar").waitFor({ timeout: 15_000 });
}

async function logout() {
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
}

let crashed = null;
try {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 20_000 });
  await audit("acceso · iniciar sesión");
  await page.getByRole("button", { name: "Es mi primera vez" }).click();
  await audit("acceso · registro");
  await page.getByRole("button", { name: "Ya tengo cuenta" }).click();
  await page.getByRole("button", { name: "He olvidado mi contraseña" }).click();
  await audit("acceso · recuperar contraseña");
  await page.getByRole("button", { name: /Volver|Ya tengo cuenta/ }).first().click();
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();

  for (const [who, email] of [
    ["Ana (titular)", "ana@demo.legado.test"],
    ["Luis (destinatario)", "luis@demo.legado.test"],
    ["Revisora", "revisora@demo.legado.test"],
    ["Aseguradora", "aseguradora@demo.legado.test"],
  ]) {
    await login(email);
    await visitAll(who);
    if (who.startsWith("Ana")) {
      await page.getByRole("button", { name: "Bloquear ahora" }).click();
      await page.getByRole("heading", { name: "La app está bloqueada" }).waitFor();
      await audit(`${who} · pantalla de bloqueo`);
      await page.getByLabel(/^Contraseña/).fill(password);
      await page.getByRole("button", { name: "Desbloquear" }).click();
      await page.locator("nav.sidebar").waitFor();
    }
    await logout();
  }
} catch (error) {
  crashed = error;
} finally {
  await app.close();
  await stopBackend(backend);
}
rmSync(userData, { recursive: true, force: true });

console.log(`\nPantallas auditadas: ${screens}. Reglas incumplidas: ${found.size}.`);
for (const [id, e] of found) {
  console.log(`\n[${e.impact}] ${id}: ${e.help}\n  pantallas: ${[...e.screens].join(" | ")}\n  elementos: ${[...e.nodes].slice(0, 6).join(" | ")}`);
}
if (crashed) {
  console.log(`\nLa auditoría se interrumpió: ${crashed.message}`);
  process.exit(2);
}
process.exit(found.size ? 1 : 0);
