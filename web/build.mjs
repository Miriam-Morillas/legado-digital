#!/usr/bin/env node
// Generador de la web pública de presentación y descarga. Sin dependencias.
//
//   node web/build.mjs [--out web/dist]
//
// Lee config/brand.json, web/data/features.json, web/data/releases.json y las
// plantillas de web/src, y escribe un sitio estático en web/dist.
// No hay JavaScript en las páginas generadas ni recursos de terceros.

import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(WEB_DIR, "..");

// ---------------------------------------------------------------- utilidades
export function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function lookup(ctx, key) {
  return key.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), ctx);
}

/** {{clave}} escapa HTML; {{{clave}}} inserta HTML ya generado por este script. */
export function render(template, ctx) {
  return template.replace(
    /\{\{\{\s*([\w.-]+)\s*\}\}\}|\{\{\s*([\w.-]+)\s*\}\}/g,
    (_m, raw, esc) => {
      const key = raw ?? esc;
      const val = lookup(ctx, key);
      if (val === undefined || val === null) {
        throw new Error(`Plantilla: falta la clave «${key}»`);
      }
      return raw ? String(val) : escapeHtml(val);
    },
  );
}

// ---------------------------------------------------------------- funciones (estado visible)
const STATUS = {
  planned: { label: "Previsto", icon: "○" },
  in_progress: { label: "En construcción", icon: "◐" },
  verified: { label: "Disponible en la demo", icon: "●" },
};

export function chipHtml(status) {
  const s = STATUS[status];
  if (!s) throw new Error(`Estado de función desconocido: ${status}`);
  return (
    `<span class="chip chip--${status}"><span class="sr-only">Estado: </span>` +
    `<span aria-hidden="true">${s.icon}</span> ${s.label}</span>`
  );
}

/** Las funciones de la segunda etapa no se anuncian hasta que están verificadas. */
export function visibleFeatures(features) {
  return features.filter((f) => f.stage !== 2 || f.status === "verified");
}

export function renderFeatureCards(features, group) {
  return visibleFeatures(features)
    .filter((f) => f.group === group)
    .map(
      (f) =>
        `<article class="card">\n  <h3>${escapeHtml(f.title)}</h3>\n  <p>${escapeHtml(f.text)}</p>\n` +
        `  <p class="card__status">${chipHtml(f.status)}</p>\n</article>`,
    )
    .join("\n");
}

// ---------------------------------------------------------------- descargas
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Valida el manifiesto. Una descarga «available» exige archivo real con el
 * mismo SHA-256 y tamaño; una «pending» no puede llevar archivo ni hash.
 */
export function verifyReleases(manifest, downloadsDir) {
  const errors = [];
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.releases)) {
    throw new Error("releases.json: schemaVersion 1 y lista «releases» obligatorios");
  }
  for (const r of manifest.releases) {
    const id = r.platform ?? "(sin plataforma)";
    for (const k of ["platform", "label", "format", "arch", "requirements", "status"]) {
      if (typeof r[k] !== "string" || !r[k]) errors.push(`${id}: falta «${k}»`);
    }
    if (r.status === "available") {
      if (typeof r.version !== "string" || !r.version) errors.push(`${id}: versión obligatoria`);
      if (typeof r.file !== "string" || !FILE_RE.test(r.file)) {
        errors.push(`${id}: nombre de archivo no válido`);
      } else {
        const path = join(downloadsDir, r.file);
        if (!existsSync(path) || !statSync(path).isFile()) {
          errors.push(`${id}: no existe web/downloads/${r.file}`);
        } else {
          if (!HASH_RE.test(r.sha256 ?? "")) {
            errors.push(`${id}: sha256 ausente o mal formado`);
          } else if (sha256File(path) !== r.sha256) {
            errors.push(`${id}: el SHA-256 del manifiesto no coincide con el archivo`);
          }
          if (!Number.isInteger(r.size) || statSync(path).size !== r.size) {
            errors.push(`${id}: el tamaño del manifiesto no coincide con el archivo`);
          }
        }
      }
    } else if (r.status === "pending") {
      if (r.file || r.sha256 || r.size) {
        errors.push(`${id}: una descarga pendiente no puede declarar archivo, hash ni tamaño`);
      }
      if (typeof r.statusNote !== "string" || !r.statusNote) {
        errors.push(`${id}: falta «statusNote» para explicar por qué no está disponible`);
      }
    } else {
      errors.push(`${id}: status debe ser «available» o «pending»`);
    }
  }
  if (errors.length) throw new Error("releases.json no es válido:\n- " + errors.join("\n- "));
  return manifest.releases;
}

function formatSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

export function renderDownloads(releases) {
  return releases
    .map((r) => {
      const ok = r.status === "available";
      const rows = [
        ["Formato", r.format],
        ["Arquitectura", r.arch],
        ["Requisitos", r.requirements],
        ["Versión", ok ? r.version : "Sin versión publicada"],
      ];
      if (ok) rows.push(["Tamaño", formatSize(r.size)]);
      const dl = rows
        .map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`)
        .join("");
      const action = ok
        ? `<a class="btn" href="descargas/${escapeHtml(r.file)}" download>Descargar para ${escapeHtml(r.label)}</a>\n` +
          `  <p class="hash"><span>SHA-256</span> <code>${r.sha256}</code></p>`
        : `<button class="btn btn--disabled" type="button" disabled>Descargar para ${escapeHtml(r.label)}: aún no disponible</button>\n` +
          `  <p class="card__note">${escapeHtml(r.statusNote)}</p>`;
      return (
        `<article class="card card--download" aria-labelledby="dl-${escapeHtml(r.platform)}">\n` +
        `  <h3 id="dl-${escapeHtml(r.platform)}">${escapeHtml(r.label)}</h3>\n  <dl class="specs">${dl}</dl>\n  ${action}\n</article>`
      );
    })
    .join("\n");
}

// ---------------------------------------------------------------- marca y estilos
function kebab(s) {
  return s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
}

export function tokensCss(colors) {
  const vars = Object.entries(colors)
    .map(([k, v]) => `  --c-${kebab(k)}: ${v};`)
    .join("\n");
  return `/* Generado por web/build.mjs a partir de config/brand.json. No editar. */\n:root {\n${vars}\n}\n`;
}

// ---------------------------------------------------------------- construcción
const PAGES = [
  { file: "index.html", title: (b) => `${b.name}: ${b.slogan}` },
  { file: "privacidad.html", title: (b) => `Privacidad (texto de demostración) · ${b.name}` },
  { file: "condiciones.html", title: (b) => `Condiciones (texto de demostración) · ${b.name}` },
  { file: "conservacion.html", title: (b) => `Conservación y salida (texto de demostración) · ${b.name}` },
];

const ASSETS = [
  ["design/logo/logo-horizontal.svg", "assets/logo-horizontal.svg"],
  ["design/logo/symbol-color.svg", "assets/symbol-color.svg"],
  ["design/icons/favicon.svg", "favicon.svg"],
  ["design/icons/favicon.ico", "favicon.ico"],
];

export function build(opts = {}) {
  const root = opts.root ?? ROOT;
  const outDir = resolve(opts.outDir ?? join(root, "web", "dist"));
  const brand = opts.brand ?? readJson(join(root, "config", "brand.json"));
  const features = (opts.features ?? readJson(join(root, "web", "data", "features.json"))).features;
  const manifest = opts.releases ?? readJson(join(root, "web", "data", "releases.json"));
  const downloadsDir = opts.downloadsDir ?? join(root, "web", "downloads");

  // El logo es un SVG con el nombre convertido a trazados: debe corresponder al nombre actual.
  const stampPath = join(root, "design", "logo", "brand-stamp.json");
  if (!opts.allowStaleLogo) {
    const stamp = existsSync(stampPath) ? readJson(stampPath) : null;
    if (!stamp || stamp.name !== brand.name) {
      throw new Error(
        `El logo se generó para «${stamp?.name ?? "?"}» y la marca actual es «${brand.name}». ` +
          "Ejecuta: python3 design/make_logo.py && python3 design/make_icons.py",
      );
    }
  }

  const releases = verifyReleases(manifest, downloadsDir);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "assets"), { recursive: true });

  const chip = Object.fromEntries(features.map((f) => [f.id, chipHtml(f.status)]));
  const ctx = {
    brand: {
      name: brand.name,
      slogan: brand.slogan,
      nameNote: brand.nameNote,
      lang: brand.lang,
      metaDescription: brand.metaDescription,
    },
    chip,
    cards: {
      funciones: renderFeatureCards(features, "funciones"),
      privacidad: renderFeatureCards(features, "privacidad"),
    },
    downloads: renderDownloads(releases),
    year: String(new Date().getFullYear()),
  };

  const layout = readFileSync(join(WEB_DIR, "src", "layout.html"), "utf8");
  for (const page of PAGES) {
    const body = render(readFileSync(join(WEB_DIR, "src", page.file), "utf8"), ctx);
    const html = render(layout, { ...ctx, title: page.title(brand), content: body });
    writeFileSync(join(outDir, page.file), html);
  }

  copyFileSync(join(WEB_DIR, "src", "styles.css"), join(outDir, "styles.css"));
  writeFileSync(join(outDir, "tokens.css"), tokensCss(brand.colors));
  for (const [from, to] of ASSETS) copyFileSync(join(root, from), join(outDir, to));

  // Solo se publican archivos verificados contra el manifiesto.
  const published = releases.filter((r) => r.status === "available");
  if (published.length) mkdirSync(join(outDir, "descargas"), { recursive: true });
  for (const r of published) copyFileSync(join(downloadsDir, r.file), join(outDir, "descargas", r.file));
  writeFileSync(join(outDir, "releases.json"), JSON.stringify({ schemaVersion: 1, releases }, null, 2) + "\n");

  return { outDir, pages: PAGES.map((p) => p.file), available: published.map((r) => r.file) };
}

// ---------------------------------------------------------------- CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--out");
  try {
    const res = build({ outDir: i > 0 ? process.argv[i + 1] : undefined });
    console.log(`Web generada en ${res.outDir}`);
    console.log(`Páginas: ${res.pages.join(", ")}`);
    console.log(`Descargas activas: ${res.available.length ? res.available.join(", ") : "ninguna (pendientes)"}`);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  }
}
