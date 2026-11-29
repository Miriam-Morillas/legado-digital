// Pruebas del generador de la web:  node --test web/tests/
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build, chipHtml, renderDownloads, renderFeatureCards, verifyReleases, escapeHtml } from "../build.mjs";
import { resolveInside } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const tmp = () => mkdtempSync(join(tmpdir(), "legado-web-"));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const realReleases = () => readJson("web/data/releases.json");
const realFeatures = () => readJson("web/data/features.json");

/** Manifiesto con una descarga activa apoyada en un archivo de prueba creado en un directorio temporal. */
/** El manifiesto real con todas las plataformas pendientes: las pruebas del mecanismo no dependen de lo publicado. */
function pendingReleases() {
  const manifest = realReleases();
  for (const r of manifest.releases) Object.assign(r, { status: "pending", statusNote: r.statusNote || "Pendiente.", version: null, file: null, sha256: null, size: null });
  return manifest;
}

function fixtureWithArtifact() {
  const dir = tmp();
  const bytes = Buffer.from("contenido de prueba del artefacto, no es un instalador real");
  writeFileSync(join(dir, "prueba-1.0.0.exe"), bytes);
  const manifest = pendingReleases();
  Object.assign(manifest.releases[0], {
    status: "available",
    version: "1.0.0",
    file: "prueba-1.0.0.exe",
    sha256: sha(bytes),
    size: bytes.length,
  });
  return { dir, manifest, bytes };
}

// ------------------------------------------------------------------ manifiesto de descargas
test("el manifiesto real es válido: cada descarga activa tiene su archivo real y su SHA-256", () => {
  const dir = join(ROOT, "web", "downloads");
  const releases = verifyReleases(realReleases(), dir);
  assert.deepEqual(releases.map((r) => r.platform), ["windows"]);
  for (const r of releases) {
    if (r.status === "available") {
      assert.equal(sha(readFileSync(join(dir, r.file))), r.sha256);
    } else {
      assert.ok(!r.file && !r.sha256 && r.statusNote);
    }
  }
});

test("una descarga pendiente se muestra desactivada y sin enlace", () => {
  const html = renderDownloads(verifyReleases(pendingReleases(), tmp()));
  assert.match(html, /<button class="btn btn--disabled" type="button" disabled>/);
  assert.doesNotMatch(html, /href="descargas\//);
  assert.doesNotMatch(html, /<code>[0-9a-f]{64}<\/code>/);
});

test("una descarga activa con archivo y SHA-256 correctos se publica con su hash", () => {
  const { dir, manifest, bytes } = fixtureWithArtifact();
  const out = tmp();
  const res = build({ outDir: out, releases: manifest, downloadsDir: dir });
  assert.deepEqual(res.available, ["prueba-1.0.0.exe"]);
  const html = readFileSync(join(out, "index.html"), "utf8");
  assert.match(html, /href="descargas\/prueba-1.0.0.exe" download/);
  assert.ok(html.includes(sha(bytes)), "la página muestra el SHA-256");
  assert.deepEqual(readFileSync(join(out, "descargas", "prueba-1.0.0.exe")), bytes);
  // Una plataforma pendiente se muestra desactivada, sin enlace
  const pendingOut = tmp();
  build({ outDir: pendingOut, releases: pendingReleases(), downloadsDir: dir });
  assert.match(readFileSync(join(pendingOut, "index.html"), "utf8"), /Descargar para Windows: aún no disponible/);
});

test("el generador falla si el SHA-256 del manifiesto no coincide con el archivo", () => {
  const { dir, manifest } = fixtureWithArtifact();
  manifest.releases[0].sha256 = "0".repeat(64);
  assert.throws(() => verifyReleases(manifest, dir), /no coincide con el archivo/);
});

test("el generador falla si el archivo declarado no existe", () => {
  const { dir, manifest } = fixtureWithArtifact();
  manifest.releases[0].file = "no-existe.exe";
  assert.throws(() => verifyReleases(manifest, dir), /no existe web\/downloads\/no-existe.exe/);
});

test("el generador falla si el tamaño declarado no coincide", () => {
  const { dir, manifest } = fixtureWithArtifact();
  manifest.releases[0].size += 1;
  assert.throws(() => verifyReleases(manifest, dir), /tamaño del manifiesto/);
});

test("se rechazan nombres de archivo con rutas manipuladas", () => {
  for (const bad of ["../secreto.txt", "sub/dir.AppImage", "..\\x.exe", "/etc/passwd", ".oculto"]) {
    const { dir, manifest } = fixtureWithArtifact();
    manifest.releases[0].file = bad;
    assert.throws(() => verifyReleases(manifest, dir), /nombre de archivo no válido/, bad);
  }
});

test("una descarga pendiente no puede declarar archivo, hash ni tamaño", () => {
  const manifest = pendingReleases();
  manifest.releases[0].sha256 = "a".repeat(64);
  assert.throws(() => verifyReleases(manifest, tmp()), /pendiente no puede declarar/);
});

test("una descarga activa exige versión", () => {
  const { dir, manifest } = fixtureWithArtifact();
  manifest.releases[0].version = null;
  assert.throws(() => verifyReleases(manifest, dir), /versión obligatoria/);
});

// ------------------------------------------------------------------ estado de las funciones
test("solo se anuncia como disponible lo que está «verificado» en CHECKLIST.md", () => {
  const out = tmp();
  build({ outDir: out });
  const html = readFileSync(join(out, "index.html"), "utf8");
  const checklist = readFileSync(new URL("../../CHECKLIST.md", import.meta.url), "utf8");
  // Incluye la segunda etapa (D01-D03): solo se muestra si está verificada, con su fila en «verificado».
  const verified = realFeatures().features.filter((f) => f.status === "verified");
  for (const f of verified) {
    assert.ok(f.checklist, `${f.id}: una función «verified» debe indicar su fila de CHECKLIST.md`);
    const row = checklist.split("\n").find((line) => line.startsWith(`| ${f.checklist} |`));
    assert.ok(row, `${f.id}: no existe la fila ${f.checklist}`);
    assert.match(row, /\| `verificado` \|/, `${f.id}: la fila ${f.checklist} no está en «verificado»`);
  }
  assert.equal((html.match(/chip--verified/g) ?? []).length, verified.length);
  const planned = realFeatures().features.filter((f) => f.status === "planned" && f.stage !== 2);
  assert.equal((html.match(/chip--planned/g) ?? []).length, planned.length);
});

test("las funciones de la segunda etapa no aparecen hasta estar verificadas", () => {
  const features = realFeatures();
  // Con las tres sin verificar no aparece ninguna
  for (const f of features.features) if (f.stage === 2) f.status = "planned";
  assert.doesNotMatch(renderFeatureCards(features.features, "funciones"), /Ensayo privado|Guía portable|Revisión de preparación/);

  const ensayo = features.features.find((f) => f.id === "ensayo");
  ensayo.status = "verified";
  const html = renderFeatureCards(features.features, "funciones");
  assert.match(html, /Ensayo privado/);
  assert.match(html, /Disponible en la demo/);
  assert.doesNotMatch(html, /Guía portable/);
});

test("las etiquetas de estado llevan texto, no solo color", () => {
  assert.match(chipHtml("planned"), /Previsto/);
  assert.match(chipHtml("in_progress"), /En construcción/);
  assert.match(chipHtml("verified"), /Disponible en la demo/);
  assert.throws(() => chipHtml("otro"), /desconocido/);
});

// ------------------------------------------------------------------ marca centralizada
test("el nombre de la marca sale de config/brand.json y se escapa", () => {
  const brand = { ...readJson("config/brand.json"), name: "Nombre <b>nuevo</b> & Co" };
  const out = tmp();
  build({ outDir: out, brand, allowStaleLogo: true });
  const html = readFileSync(join(out, "index.html"), "utf8");
  assert.ok(html.includes("Nombre &lt;b&gt;nuevo&lt;/b&gt; &amp; Co"));
  assert.ok(!html.includes("<b>nuevo</b>"));
});

test("si cambia el nombre y no se regenera el logo, el generador avisa", () => {
  const brand = { ...readJson("config/brand.json"), name: "Otro nombre" };
  assert.throws(() => build({ outDir: tmp(), brand }), /make_logo\.py/);
});

test("escapeHtml neutraliza comillas y etiquetas", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

// ------------------------------------------------------------------ sitio generado
test("el sitio generado es estático, sin scripts, sin recursos externos y sin marcas ajenas", () => {
  const out = tmp();
  build({ outDir: out });
  const pages = readdirSync(out).filter((f) => f.endsWith(".html"));
  assert.deepEqual(pages.sort(), ["condiciones.html", "conservacion.html", "index.html", "privacidad.html"]);

  for (const name of [...pages, "styles.css", "tokens.css"]) {
    const text = readFileSync(join(out, name), "utf8");
    assert.doesNotMatch(text, /<script/i, `${name} no debe incluir scripts`);
    assert.doesNotMatch(text, /(?:src|href)=["']?(?:https?:)?\/\//i, `${name} no debe cargar recursos remotos`);
    assert.doesNotMatch(text, /url\(\s*["']?(?:https?:)?\/\//i, `${name}: url() remoto`);
    assert.doesNotMatch(text, /occident|milegadodigital|mi legado digital/i, `${name} no debe citar a competidores`);
  }
  for (const name of pages) {
    const text = readFileSync(join(out, name), "utf8");
    assert.match(text, /<html lang="es">/);
    assert.match(text, /Content-Security-Policy/);
  }
});

test("todos los enlaces y recursos locales del sitio existen", () => {
  const out = tmp();
  build({ outDir: out });
  for (const name of readdirSync(out).filter((f) => f.endsWith(".html"))) {
    const text = readFileSync(join(out, name), "utf8");
    const targets = [...text.matchAll(/(?:href|src)="([^"#:]+)(?:#[^"]*)?"/g)].map((m) => m[1]);
    for (const t of new Set(targets)) assert.ok(existsSync(join(out, t)), `${name} apunta a ${t}, que no existe`);
  }
});

test("las páginas provisionales se identifican como textos de demostración", () => {
  const out = tmp();
  build({ outDir: out });
  for (const name of ["privacidad.html", "condiciones.html", "conservacion.html"]) {
    assert.match(readFileSync(join(out, name), "utf8"), /Texto provisional de demostración/);
  }
});

test("el sitio no ofrece panel de gestión, registro ni formularios", () => {
  const out = tmp();
  build({ outDir: out });
  for (const name of readdirSync(out).filter((f) => f.endsWith(".html"))) {
    const text = readFileSync(join(out, name), "utf8");
    assert.doesNotMatch(text, /<form|<input|type="password"/i, `${name} no debe tener formularios`);
  }
});

// ------------------------------------------------------------------ servidor de vista previa
test("el servidor de vista previa no sale de su carpeta", () => {
  const root = resolve("/tmp/ld-dist");
  assert.equal(resolveInside(root, "/index.html"), join(root, "index.html"));
  assert.equal(resolveInside(root, "/"), join(root, "index.html"));
  // Los intentos de subir de nivel se confinan dentro de la raíz o se rechazan; nunca salen de ella.
  for (const bad of ["/../secreto", "/%2e%2e/secreto", "/..%2fsecreto", "/a/../../b", "/..\\..\\secreto"]) {
    const r = resolveInside(root, bad);
    assert.ok(r === null || r.startsWith(root + sep), `${bad} -> ${r}`);
  }
  // Un byte nulo o una codificación rota se rechazan directamente.
  assert.equal(resolveInside(root, "/x%00y"), null);
  assert.equal(resolveInside(root, "/%E0%A4%A"), null);
});
