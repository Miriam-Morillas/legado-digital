// T13: recorridos principales solo con el teclado, foco visible y estados vacíos.
// Uso: pnpm run test:e2e:teclado  (base de datos propia «legado_e2e_teclado»; ventana fuera de la vista)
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
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-teclado-"));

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

const env = freshTestDatabase("legado_e2e_teclado");
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const backend = await startBackend(port, env);
const email = `teclado-${Date.now()}@e2e.legado.test`;
const password = "clave-de-prueba-teclado-larga";
await fetch(`${url}/api/v1/auth/register/`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, display_name: "Persona Teclado", password }),
});

const app = await electron.launch({
  executablePath: require("electron"),
  args: [desktopDir],
  env: { ...process.env, LEGADO_BACKEND_URL: url, LEGADO_USER_DATA_DIR: userData, LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1" },
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");

const focused = () =>
  page.evaluate(() => {
    const el = document.activeElement;
    return (el?.getAttribute("aria-label") || el?.textContent || el?.getAttribute("id") || "").trim();
  });

/** Pulsa Tab hasta que el foco llega a un control cuyo nombre coincide. Falla si no llega en `max` pulsaciones. */
async function tabTo(match, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const name = await focused();
    if (typeof match === "string" ? name === match : match.test(name)) return;
  }
  throw new Error(`Con el tabulador no se llega a «${match}»`);
}

async function focusRing() {
  return page.evaluate(() => {
    const s = getComputedStyle(document.activeElement);
    return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
  });
}

// Que una espera fallida no deje la prueba colgada minutos: 8 s por acción como mucho.
page.setDefaultTimeout(8_000);

try {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 20_000 });

  await step("acceso solo con teclado: el primer Tab lleva a «Saltar al contenido» y el formulario se envía con Intro", async () => {
    // La pantalla pone el foco en el título (para lectores de pantalla). Hacia atrás con Mayús+Tab se llega al
    // enlace «Saltar al contenido», que es el primer control de la página.
    let back = "";
    for (let i = 0; i < 6 && back !== "Saltar al contenido"; i++) {
      await page.keyboard.press("Shift+Tab");
      back = await focused();
    }
    assert.equal(back, "Saltar al contenido");
    assert.equal(
      await page.evaluate(() => document.querySelector("a[href], button, input, select, textarea")?.textContent?.trim()),
      "Saltar al contenido",
    );
    // Siguiendo con Tab se llega al campo del correo
    for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement?.getAttribute("type") === "email")); i++) {
      await page.keyboard.press("Tab");
    }
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "email");
    await page.keyboard.type(email);
    await page.keyboard.press("Tab");
    await page.keyboard.type(password);
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
  });

  await step("el menú lateral se recorre con Tab en orden y cada apartado se abre con Intro", async () => {
    for (const name of ["Personas de confianza", "Documentos", "Actividad", "Mi legado"]) {
      await tabTo(name);
      assert.equal(await focusRing(), true, `foco visible en «${name}»`);
      await page.keyboard.press("Enter");
      await page.locator("main h1").first().waitFor();
    }
    await page.getByText("Todavía no has añadido nada.").waitFor(); // estado vacío útil, tras «Cargando…»
  });

  await step("añadir un elemento solo con teclado, con validación y aviso de guardado", async () => {
    await tabTo("Añadir elemento");
    await page.keyboard.press("Enter");
    // El foco va solo al primer campo del formulario
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "INPUT");
    await page.keyboard.press("Enter"); // enviar vacío
    await page.getByText("Escribe un nombre.").waitFor();
    await page.keyboard.type("Correo de teclado");
    await tabTo("Añadir");
    await page.keyboard.press("Enter");
    await page.getByRole("status").filter({ hasText: "«Correo de teclado» añadido." }).waitFor();
    await page.getByTestId("inventory-item").filter({ hasText: "Correo de teclado" }).waitFor();
    // Tras guardar, el foco vuelve a «Añadir elemento»
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Añadir elemento").catch(async (e) => {
      throw new Error(`${e.message}
Foco en: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`);
    });
  });

  await step("Escape cierra el formulario sin guardar y devuelve el foco", async () => {
    await page.keyboard.press("Enter");
    await page.keyboard.type("No se guarda");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("form.form--panel"));
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Añadir elemento");
    assert.equal(await page.getByTestId("inventory-item").filter({ hasText: "No se guarda" }).count(), 0);
  });

  await step("eliminar pide confirmación y se completa con teclado", async () => {
    await tabTo("Eliminar Correo de teclado");
    await page.keyboard.press("Enter");
    assert.equal(await focused(), "Sí, eliminar"); // el foco va a la confirmación
    await page.keyboard.press("Enter");
    await page.getByText("Todavía no has añadido nada.").waitFor();
  });

  await step("«Estoy bien» se confirma con teclado", async () => {
    await page.getByRole("button", { name: "Actividad", exact: true }).focus();
    await page.keyboard.press("Enter");
    await tabTo("Estoy bien · Confirmar actividad");
    assert.equal(await focusRing(), true);
    await page.keyboard.press("Enter");
    await page.getByRole("status").filter({ hasText: "Gracias" }).waitFor();
  });

  await step("todos los controles tienen nombre accesible y las imágenes de contenido tienen texto alternativo", async () => {
    const problems = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll("button, a[href], input, select, textarea")) {
        const id = el.getAttribute("id");
        const label = el.getAttribute("aria-label") || el.textContent?.trim() || (id && document.querySelector(`label[for="${id}"]`)?.textContent?.trim()) || el.closest("label")?.textContent?.trim();
        if (!label) bad.push(el.outerHTML.slice(0, 80));
      }
      for (const img of document.querySelectorAll("img")) if (!img.hasAttribute("alt")) bad.push(img.outerHTML.slice(0, 80));
      return bad;
    });
    assert.deepEqual(problems, []);
  });
} finally {
  await app.close();
  await stopBackend(backend);
}

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas.`);
process.exit(failed ? 1 : 0);
