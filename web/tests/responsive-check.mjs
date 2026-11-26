#!/usr/bin/env node
// Comprobación en navegador real de la web generada (web/dist).
//
//   node web/build.mjs && node web/tests/responsive-check.mjs [--shots CARPETA]
//
// Requiere el paquete `playwright` (o `playwright-core`) y un Chrome/Chromium:
//   - CHROME_PATH=/ruta/al/chrome si no usas el navegador que descarga Playwright.
//   - PLAYWRIGHT_MODULE_PATH=/ruta/a/node_modules si Playwright está instalado fuera del proyecto.
// Si faltan, el script lo dice y termina con código 2 (no cuenta como prueba superada).
//
// Comprueba, para varios anchos y para cada página:
//   1. que no hay desbordamiento horizontal;
//   2. que todas las imágenes cargan;
//   3. que los enlaces internos con ancla apuntan a un id existente;
//   4. que el teclado llega al contenido con un foco visible;
//   5. que el servidor envía las cabeceras de seguridad esperadas.

import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { server } from "../serve.mjs";

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const extra = process.env.PLAYWRIGHT_MODULE_PATH;
  for (const name of ["playwright", "playwright-core"]) {
    for (const opts of extra ? [{}, { paths: [extra] }] : [{}]) {
      try {
        return require(require.resolve(name, opts));
      } catch {
        /* probar la siguiente opción */
      }
    }
  }
  return null;
}

const pw = loadPlaywright();
if (!pw) {
  console.error("Falta el paquete playwright. Instálalo (npm i -D playwright) o define PLAYWRIGHT_MODULE_PATH.");
  process.exit(2);
}

const shotsDir = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const WIDTHS = [320, 375, 768, 1024, 1280];
const PAGES = ["index.html", "privacidad.html", "condiciones.html", "conservacion.html"];
const failures = [];
const fail = (msg) => failures.push(msg);

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await pw.chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("requestfailed", (r) => consoleErrors.push(`petición fallida: ${r.url()}`));

  for (const file of PAGES) {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const resp = await page.goto(`${base}/${file}`, { waitUntil: "load" });
      if (resp.status() !== 200) fail(`${file}: estado HTTP ${resp.status()}`);

      if (width === WIDTHS[0] && file === PAGES[0]) {
        const h = resp.headers();
        if (!/default-src 'none'/.test(h["content-security-policy"] ?? "")) fail("falta la cabecera CSP restrictiva");
        if (h["x-content-type-options"] !== "nosniff") fail("falta X-Content-Type-Options: nosniff");
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) fail(`${file} a ${width}px: desbordamiento horizontal de ${overflow}px`);

      const broken = await page.evaluate(() =>
        [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute("src")),
      );
      if (broken.length) fail(`${file} a ${width}px: imágenes sin cargar: ${broken.join(", ")}`);

      if (shotsDir) await page.screenshot({ path: join(shotsDir, `${file.replace(".html", "")}-${width}.png`), fullPage: true });
    }
  }

  // Anclas internas del índice y de las demás páginas
  for (const file of PAGES) {
    await page.goto(`${base}/${file}`);
    const links = await page.evaluate(() =>
      [...document.querySelectorAll("a[href*='#']")].map((a) => a.getAttribute("href")),
    );
    for (const href of new Set(links)) {
      const [target, id] = href.split("#");
      const url = target ? `${base}/${target}` : `${base}/${file}`;
      await page.goto(url);
      if (!(await page.evaluate((i) => !!document.getElementById(i), id))) fail(`${file}: el ancla ${href} no existe`);
    }
  }

  // Teclado: primer Tab = enlace «Saltar al contenido» visible; después, foco visible en cada elemento
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/index.html`);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return {
        name: (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 40),
        outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2,
        visible: box.width > 0 && box.height > 0,
      };
    });
    if (!info) continue;
    if (!info.visible) fail(`teclado: el elemento «${info.name}» recibe foco sin ser visible`);
    if (!info.outline) fail(`teclado: sin contorno de foco en «${info.name}»`);
    seen.add(info.name);
  }
  if (seen.size < 15) fail(`teclado: solo se alcanzaron ${seen.size} elementos enfocables distintos`);

  if (consoleErrors.length) fail(`errores de consola o de red: ${consoleErrors.join(" | ")}`);
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error("FALLOS:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log(`OK: ${PAGES.length} páginas × ${WIDTHS.length} anchos (${WIDTHS.join(", ")} px), anclas, imágenes, teclado y cabeceras.`);
