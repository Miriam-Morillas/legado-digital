// Sensor del harness (PostToolUse): tras editar un archivo, ejecuta la comprobación rápida que le toca
// y, si falla, devuelve el error al agente (código 2) para que lo corrija antes de seguir.
//   desktop/src/**/*.ts(x)  → pnpm run typecheck (tsc del proceso principal y del renderer)
//   backend/**/*.py         → python -m py_compile (sintaxis; las pruebas completas se lanzan con /verificar)
//   config/brand.json, web/data/*.json → JSON válido
// Otros archivos: no hace nada. Nunca modifica archivos.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

let input = {};
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  process.exit(0); // sin datos legibles: no bloquear
}
const file = input.tool_input?.file_path;
if (!file) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../..");
const rel = path.relative(root, path.resolve(file)).split(path.sep).join("/");
if (rel.startsWith("..")) process.exit(0); // fuera del proyecto

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", shell: process.platform === "win32", timeout: 110_000 });
  return { ok: r.status === 0, out: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}
function fail(what, out) {
  process.stderr.write(`${what} ha fallado tras editar ${rel}:\n${out.split("\n").slice(-25).join("\n")}\n`);
  process.exit(2);
}

if (/^desktop\/src\/.*\.tsx?$/.test(rel)) {
  const r = run("pnpm", ["run", "--silent", "typecheck"], path.join(root, "desktop"));
  if (!r.ok) fail("La comprobación de tipos (pnpm run typecheck)", r.out);
} else if (/^backend\/.*\.py$/.test(rel) && !rel.includes("/.venv/")) {
  const venv = path.join(root, "backend", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const r = run(`"${venv}"`, ["-m", "py_compile", `"${path.resolve(file)}"`], path.join(root, "backend"));
  if (!r.ok) fail("La comprobación de sintaxis de Python", r.out);
} else if (/^(config\/brand\.json|web\/data\/[^/]+\.json)$/.test(rel)) {
  try {
    JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    fail("La lectura del JSON", String(e.message));
  }
}
process.exit(0);
