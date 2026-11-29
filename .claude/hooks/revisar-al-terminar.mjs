// Sensor del harness (Stop): antes de que el agente dé el turno por terminado, revisa los archivos cambiados
// (sin confirmar y sin seguimiento) contra las reglas no negociables de autenticación (CLAUDE.md, manual «Login y
// sesiones») y, si se ha tocado la autenticación, ejecuta sus pruebas de seguridad. Si algo falla, devuelve el
// motivo (código 2) para que se corrija antes de terminar.
//
// Uso manual: node .claude/hooks/revisar-al-terminar.mjs --todo   (revisa todo el repositorio, no solo lo cambiado)
// Nunca modifica archivos.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const all = process.argv.includes("--todo");
let input = {};
if (!all) {
  try {
    input = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    input = {};
  }
}

const root =
  process.env.CLAUDE_PROJECT_DIR ||
  path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../..");

function git(args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
}

const files = all
  ? git(["ls-files"])
  : [...new Set([...git(["diff", "--name-only", "HEAD"]), ...git(["ls-files", "--others", "--exclude-standard"])])];

const PROTECTED = "backend/accounts/tests/test_sessions.py";
const SECRET_WORDS = /token|sesi[oó]n|session|cookie|password|contrase[nñ]a|secret/i;

/** Reglas: dónde se aplican, qué buscan y por qué. Los tests y la propia guía quedan fuera salvo que se diga. */
const RULES = [
  {
    where: (f) => f.startsWith("desktop/src/") && /\.(ts|tsx)$/.test(f),
    test: (line) => /sessionStorage/.test(line),
    why: "sessionStorage está prohibido: la sesión solo vive en el proceso principal (cookie cifrada con safeStorage).",
  },
  {
    where: (f) => f.startsWith("desktop/src/") && /\.(ts|tsx)$/.test(f),
    test: (line) => /localStorage/.test(line) && SECRET_WORDS.test(line),
    why: "localStorage no puede guardar sesiones, tokens ni contraseñas (solo preferencias de pantalla).",
  },
  {
    where: (f) => f.startsWith("desktop/src/renderer/") && /\.(ts|tsx)$/.test(f),
    test: (line) => /\bfetch\(|XMLHttpRequest|new WebSocket\(/.test(line),
    why: "La interfaz (renderer) no toca la red: todo pasa por el proceso principal mediante IPC.",
  },
  {
    where: (f) => f.startsWith("desktop/src/") && /\.(ts|tsx)$/.test(f),
    test: (line) => /Math\.random\(/.test(line),
    why: "Math.random no sirve para secretos ni identificadores: usa crypto.randomUUID/getRandomValues.",
  },
  {
    where: (f) => f.startsWith("backend/") && f.endsWith(".py") && !f.includes("/tests/") && !f.includes("/migrations/"),
    test: (line) => /^\s*(import random\b|from random import)/.test(line),
    why: "El módulo random no sirve para secretos: usa secrets (token_urlsafe, randbelow).",
  },
  {
    where: (f) => f.startsWith("backend/") && f.endsWith(".py") && !f.includes("/tests/"),
    test: (line) => /\b(import jwt|from jwt|rest_framework_simplejwt|knox)\b/.test(line),
    why: "Sin JWT ni knox: sesiones en servidor con cookie HttpOnly (SPEC §13.2).",
  },
  {
    where: (f) => (f.startsWith("backend/") && f.endsWith(".py") && !f.includes("/tests/")) || (f.startsWith("desktop/src/") && /\.(ts|tsx)$/.test(f)),
    test: (line) =>
      /(console\.(log|info|warn|error|debug)|logger\.\w+|logging\.\w+|print)\s*\(/.test(line) &&
      /\b(password|contrase[nñ]a|raw_token|token|totp|backup_code|recovery_code)\b/i.test(line) &&
      !/\/\/ seguro-registro|# seguro-registro/.test(line),
    why: "No se registran contraseñas, tokens ni códigos (si es un falso positivo, añade el comentario «seguro-registro»).",
  },
  {
    where: (f) => f.startsWith("backend/") && f.endsWith(".py") && !f.includes("/tests/"),
    test: (line) => /hashlib\.(md5|sha1|sha256)\(.*password/i.test(line),
    why: "Las contraseñas se guardan con el hasher de Django (Argon2), nunca con MD5 ni SHA.",
  },
];

const problems = [];

if (!all && files.includes(PROTECTED)) {
  problems.push(`${PROTECTED} ha cambiado. Las pruebas de seguridad de sesiones no se modifican sin permiso explícito: si falla una, se arregla el código.`);
}

for (const f of files) {
  const rules = RULES.filter((r) => r.where(f));
  if (rules.length === 0) continue;
  const full = path.join(root, f);
  if (!existsSync(full)) continue;
  const lines = readFileSync(full, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const r of rules) if (r.test(line)) problems.push(`${f}:${i + 1}: ${r.why}\n    ${line.trim().slice(0, 160)}`);
  });
}

// Si se ha tocado la autenticación, sus pruebas de seguridad deben pasar antes de terminar.
const touchesAuth = !all && files.some((f) => /^backend\/(accounts|config)\/.*\.py$/.test(f) || f === "backend/core/errors.py");
if (touchesAuth && problems.length === 0) {
  const py = process.platform === "win32" ? path.join(root, "backend", ".venv", "Scripts", "python.exe") : path.join(root, "backend", ".venv", "bin", "python");
  if (existsSync(py)) {
    const r = spawnSync(py, ["-m", "pytest", "-q", "-o", "addopts=", "accounts/tests/test_sessions.py"], {
      cwd: path.join(root, "backend"),
      encoding: "utf8",
      timeout: 170_000,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    if (r.status !== 0) {
      const out = `${r.stdout || ""}${r.stderr || ""}`.trim().split("\n").slice(-20).join("\n");
      problems.push(`Las pruebas de seguridad de sesiones (accounts/tests/test_sessions.py) fallan tras tocar la autenticación:\n${out}`);
    }
  }
}

if (problems.length === 0) {
  if (all) process.stdout.write(`Sin incumplimientos en ${files.length} archivos.\n`);
  process.exit(0);
}

const text = `Revisión de seguridad al terminar (reglas de CLAUDE.md):\n- ${problems.join("\n- ")}\n`;
if (all) {
  process.stderr.write(text);
  process.exit(1);
}
// Si ya se bloqueó una vez en este turno, se informa sin volver a bloquear (evita un bucle sin fin).
if (input.stop_hook_active) {
  process.stderr.write(`${text}(Ya se avisó en este turno: corrígelo o explícaselo a la persona usuaria.)\n`);
  process.exit(0);
}
process.stderr.write(text);
process.exit(2);
