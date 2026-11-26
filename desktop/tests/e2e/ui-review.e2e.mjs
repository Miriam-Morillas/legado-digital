// Revisión visual: capturas de las pantallas principales a 1366×768, 1920×1080, ventana estrecha y zoom 125/150/200 %,
// con comprobaciones automáticas: sin desplazamiento horizontal, cabecera y menú fijos (solo se desplaza el contenido)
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
    const top = document.querySelector(".topbar").getBoundingClientRect().top;
    if (main) main.scrollTop = main.scrollHeight; // se desplaza el contenido…
    const after = document.querySelector(".topbar").getBoundingClientRect().top; // …y la cabecera no se mueve
    const res = {
      horizontal: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pageScrolls: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight,
      headerMoved: after - top,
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
      }
    });
  }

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
      await page.locator("nav.sidebar").getByRole("button", { name: "Mi legado" }).click();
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
