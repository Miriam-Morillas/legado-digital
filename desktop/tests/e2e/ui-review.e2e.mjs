// Revisión visual: capturas de las pantallas principales a 1366×768, 1920×1080, ventana estrecha y zoom 125/150/200 %,
// con comprobaciones automáticas: sin desplazamiento horizontal, cabecera y menú fijos (solo se desplaza el contenido),
// el menú lateral entero a la vista
// y menú plegable en ventana estrecha. El zoom de Electron aproxima el escalado de Windows (no lo sustituye).
// Uso: pnpm run test:e2e:pantallas  (capturas en tests/e2e/output/pantallas; base «legado_e2e_pantallas»)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, manage, startBackend, stopBackend } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(desktopDir, "tests", "e2e", "output", "pantallas");
mkdirSync(out, { recursive: true });
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-pantallas-"));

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

const env = freshTestDatabase("legado_e2e_pantallas");
const port = await freePort();
const backend = await startBackend(port, env);
const password = "clave-ficticia-pantallas-larga";
manage(["seed_demo", "--reset-passwords"], { ...env, DEMO_PASSWORD: password });
manage(["sync_incibe", "--from-file", `ciudadania=${path.join(desktopDir, "tests", "e2e", "fixtures", "incibe-prueba.xml")}`], env);

const app = await electron.launch({
  executablePath: require("electron"),
  args: [desktopDir],
  env: { ...process.env, LEGADO_BACKEND_URL: `http://127.0.0.1:${port}`, LEGADO_USER_DATA_DIR: userData, LEGADO_E2E_BACKGROUND: "1" },
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
page.setDefaultTimeout(10_000);

const setSize = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
const setZoom = (z) => app.evaluate(({ BrowserWindow }, z) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(z), z);
const metrics = () =>
  page.evaluate(() => {
    const main = document.querySelector(".workspace__main");
    const top = document.querySelector(".topbar").getBoundingClientRect().top; // cabecera presente en todas las pantallas
    if (main) main.scrollTop = main.scrollHeight; // se desplaza el contenido…
    const after = document.querySelector(".topbar").getBoundingClientRect().top; // …y la cabecera no se mueve
    const res = {
      horizontal: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pageScrolls: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight,
      headerMoved: after - top,
      // el menú lateral cabe entero (con «Bloquear ahora» y «Cerrar sesión») cuando está fijo a la izquierda
      sidebarOverflow: (() => {
        const nav = document.querySelector("nav.sidebar");
        return nav && getComputedStyle(nav).position !== "absolute" ? nav.scrollHeight - nav.clientHeight : 0;
      })(),
      // «Bloquear ahora» y «Cerrar sesión» se ven sin desplazar el menú (si el menú está fijo a la izquierda)
      accountHidden: (() => {
        const nav = document.querySelector("nav.sidebar");
        if (!nav || getComputedStyle(nav).position === "absolute") return [];
        const box = nav.getBoundingClientRect();
        return [...nav.querySelectorAll(".sidebar__actions button")]
          .filter((b) => { const r = b.getBoundingClientRect(); return r.top < box.top || r.bottom > box.bottom + 0.5; })
          .map((b) => b.textContent.trim());
      })(),
    };
    if (main) main.scrollTop = 0;
    return res;
  });

async function shoot(name) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
}

async function visit(label, file) {
  await page.locator("nav.sidebar button", { hasText: label }).first().click();
  await page.locator("main h1").first().waitFor();
  await shoot(file);
}

try {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 20_000 });

  await step("bienvenida a 1366×768: formulario entero a la vista, temas interactivos y «Mostrar contraseña»", async () => {
    await setSize(1366, 768);
    await setZoom(1);
    await shoot("acceso-1366x768");
    const box = await page.getByRole("button", { name: "Entrar" }).boundingBox();
    const vh = await page.evaluate(() => document.querySelector("footer").getBoundingClientRect().top);
    assert.ok(box && box.y + box.height <= vh, `«Entrar» queda fuera de la vista (${box?.y} + ${box?.height} > ${vh})`);
    const scroll = await page.evaluate(() => { const m = document.querySelector("main.access"); return m.scrollHeight - m.clientHeight; });
    assert.ok(scroll <= 1, `la bienvenida necesita desplazarse ${scroll}px a 1366×768`);
    // Temas: el elegido queda marcado y cambia la descripción (clic y teclado), sin avance automático
    const detail = page.locator("#scene-detalle");
    const first = await detail.innerText();
    await page.getByRole("button", { name: /Elige a tus personas/ }).click();
    assert.equal(await page.getByRole("button", { name: /Elige a tus personas/ }).getAttribute("aria-pressed"), "true");
    assert.notEqual(await detail.innerText(), first);
    await page.getByRole("button", { name: /Deja tus instrucciones/ }).focus();
    await page.keyboard.press("Enter");
    assert.match(await detail.innerText(), /revisora/);
    await page.waitForTimeout(1500);
    assert.match(await detail.innerText(), /revisora/, "no avanza solo");
    // Mostrar u ocultar la contraseña
    const pass = page.getByLabel(/^Contraseña/);
    await pass.fill("ejemplo-visible");
    await page.getByRole("button", { name: "Mostrar contraseña" }).click();
    assert.equal(await pass.getAttribute("type"), "text");
    await page.getByRole("button", { name: "Ocultar contraseña" }).click();
    assert.equal(await pass.getAttribute("type"), "password");
    await pass.fill("");
    const m = await metrics();
    assert.equal(m.horizontal, 0);
  });
  await step("bienvenida a 1920×1080 y en ventana estrecha: dos zonas que se apilan sin perder el acceso", async () => {
    await setSize(1920, 1080);
    await shoot("acceso-1920x1080");
    await setSize(760, 700);
    await shoot("acceso-760x700");
    const box = await page.getByRole("button", { name: "Entrar" }).boundingBox();
    assert.ok(box && box.y < 700, "en ventana estrecha el acceso va primero");
    assert.equal((await metrics()).horizontal, 0);
    await setSize(1366, 768);
  });
  await page.getByLabel(/^Correo electrónico/).fill("ana@demo.legado.test");
  await page.getByLabel(/^Contraseña/).fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.locator("nav.sidebar").waitFor();

  for (const [w, h, tag] of [
    [1366, 768, "1366x768"],
    [1920, 1080, "1920x1080"],
  ]) {
    await step(`${tag}: sin desplazamiento horizontal; cabecera y menú fijos`, async () => {
      await setSize(w, h);
      await setZoom(1);
      for (const [label, file] of [
        ["Mi legado", "mi-legado"],
        ["Necesito orientación", "orientacion"],
        ["Avisos de seguridad", "avisos"],
        ["Personas de confianza", "personas"],
        ["Mi cuenta", "cuenta"],
      ]) {
        await visit(label, `${tag}-${file}`);
        const m = await metrics();
        assert.equal(m.horizontal, 0, `${file}: desplazamiento horizontal de ${m.horizontal}px`);
        assert.equal(m.pageScrolls, 0, `${file}: se desplaza la ventana entera (debería ser solo el contenido)`);
        assert.equal(m.headerMoved, 0, `${file}: la cabecera se ha movido`);
        assert.equal(m.sidebarOverflow, 0, `${file}: el menú lateral no cabe (${m.sidebarOverflow}px ocultos)`);
        assert.deepEqual(m.accountHidden, [], `${file}: no se ven ${m.accountHidden.join(", ")}`);
      }
    });
  }

  await step("1366×680 (portátil con barra de tareas): «Bloquear ahora» y «Cerrar sesión» siempre a la vista", async () => {
    await setSize(1366, 680);
    await setZoom(1);
    await visit("Mi legado", "1366x680-mi-legado");
    await page.evaluate(() => { document.querySelector("nav.sidebar").scrollTop = 0; });
    const m = await metrics();
    assert.deepEqual(m.accountHidden, [], `no se ven ${m.accountHidden.join(", ")}`);
    assert.equal(m.horizontal, 0);
    // Con el teclado: el último enlace del menú, al recibir el foco, no queda tapado por el bloque fijo (WCAG 2.4.11)
    await page.locator("nav.sidebar").getByRole("button", { name: "Ayuda", exact: true }).focus();
    const gap = await page.evaluate(() => {
      const link = document.activeElement.getBoundingClientRect();
      return document.querySelector(".sidebar__account").getBoundingClientRect().top - link.bottom;
    });
    assert.ok(gap >= 0, `«Ayuda» con el foco queda ${-gap}px debajo del bloque de la cuenta`);
  });

  await step("ventana estrecha (760×700): el menú se repliega y se abre con «Menú» sin perder secciones", async () => {
    await setSize(760, 700);
    await setZoom(1);
    await page.waitForTimeout(300);
    const toggle = page.getByRole("button", { name: "Menú" });
    assert.equal(await toggle.isVisible(), true);
    assert.equal(await page.locator("nav.sidebar").isVisible(), false);
    await shoot("760x700-mi-legado");
    await toggle.click();
    await page.locator("nav.sidebar").getByRole("button", { name: "Avisos de seguridad" }).click(); // abre y elige
    await page.getByRole("heading", { name: "Avisos de seguridad", level: 1 }).waitFor();
    assert.equal(await page.locator("nav.sidebar").isVisible(), false, "al elegir, el menú se cierra");
    await toggle.click();
    await shoot("760x700-menu-abierto");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("nav.sidebar").isVisible(), false, "Escape cierra el menú");
    const m = await metrics();
    assert.equal(m.horizontal, 0);
  });

  for (const zoom of [1.25, 1.5, 2]) {
    await step(`zoom ${zoom * 100} % a 1366×768: todo accesible, sin desplazamiento horizontal`, async () => {
      await setSize(1366, 768);
      await setZoom(zoom);
      await page.waitForTimeout(300);
      // A 200 % la ventana equivale a 683 px de ancho: el menú pasa a ser plegable
      const narrow = await page.getByRole("button", { name: "Menú" }).isVisible();
      if (narrow) await page.getByRole("button", { name: "Menú" }).click();
      await page.locator("nav.sidebar").getByRole("button", { name: "Mi legado", exact: true }).click();
      await page.locator("main h1").first().waitFor();
      await shoot(`zoom${zoom * 100}-mi-legado`);
      const m = await metrics();
      assert.equal(m.horizontal, 0, `desplazamiento horizontal de ${m.horizontal}px`);
      assert.equal(m.headerMoved, 0);
    });
  }
  await setZoom(1);
} finally {
  await app.close();
  await stopBackend(backend);
}

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas. Capturas en ${out}`);
process.exit(failed ? 1 : 0);
