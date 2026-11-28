// Utilidades compartidas por las pruebas de extremo a extremo de la app.
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, "../../../backend");
const python =
  process.env.BACKEND_PYTHON ??
  path.join(backendDir, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

/**
 * Python escribe en UTF-8 aunque la consola use otra página de códigos (en Windows, cp1252 desde Git Bash):
 * sin esto, «revisión» llega como «revisi�n» y las comprobaciones de texto fallan según desde dónde se lancen.
 */
const PY_ENV = { PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };

/** Ejecuta un comando de gestión del backend (por ejemplo, el reloj de la demo o el planificador). */
export function manage(args, extraEnv = {}) {
  const r = spawnSync(python, ["manage.py", ...args], {
    cwd: backendDir,
    env: { ...process.env, ...PY_ENV, DJANGO_ENV: "development", ...extraEnv },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`manage.py ${args.join(" ")} ha fallado:\n${r.stderr}`);
  return r.stdout;
}

/**
 * Base de datos solo para pruebas (legado_e2e), creada de cero: así se puede adelantar el reloj de la demo sin tocar
 * los datos ni la fecha de la base de datos de la demo. Devuelve las variables para usarla.
 */
export function freshTestDatabase(name = "legado_e2e") {
  const r = spawnSync(python, ["-I", path.join(here, "prepare_db.py"), name], { cwd: backendDir, encoding: "utf8", env: { ...process.env, ...PY_ENV } });
  if (r.status !== 0) throw new Error(`No se ha podido preparar la base de datos de pruebas:\n${r.stderr}`);
  const env = { POSTGRES_DB: name };
  manage(["migrate", "--noinput"], env);
  return env;
}

export async function startBackend(port, extraEnv = {}) {
  // El llavero se crea una sola vez (idempotente): sin él, los documentos no se pueden cifrar.
  manage(["create_keys"], extraEnv);
  const proc = spawn(python, ["manage.py", "runserver", `127.0.0.1:${port}`, "--noreload"], {
    cwd: backendDir,
    env: { ...process.env, ...PY_ENV, DJANGO_ENV: "development", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`El backend se ha cerrado:\n${log}`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1/health/`);
      if (r.ok) return proc;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  proc.kill();
  throw new Error(`El backend no ha arrancado:\n${log}`);
}

export function stopBackend(proc) {
  return new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
    proc.once("exit", resolve);
    proc.kill("SIGTERM");
  });
}

/** TOTP (RFC 6238) calculado en la prueba con la clave que muestra la app: así se prueba como lo haría un móvil. */
export function totp(secretBase32, offset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secretBase32.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const mac = createHmac("sha1", key).update(counter).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
