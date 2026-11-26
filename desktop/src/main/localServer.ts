// Arranque automático del servidor local (Windows). Si al abrir la app no hay ningún servidor en la dirección por
// defecto y existe la instalación del proyecto en la carpeta conocida, la app lo arranca SIN ventana y lo para al
// cerrarse. Nunca toca un servidor que no haya arrancado ella (por ejemplo, el de «Iniciar demo.cmd»).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export const SCRIPT_NAME = "servidor-en-segundo-plano.cmd";

export interface LocalServerOptions {
  platform: NodeJS.Platform;
  /** LEGADO_BACKEND_URL: si se ha configurado otra dirección, no se arranca nada. */
  backendUrlEnv: string | undefined;
  /** LEGADO_LOCAL_SERVER_DIR: carpeta «backend» explícita (también activa el arranque en las pruebas). */
  explicitDir: string | undefined;
  /** Carpeta «Documentos» del usuario: por defecto se busca Documentos\legado-digital\backend. */
  documentsDir: string;
  /** Pruebas en segundo plano: sin arranque automático salvo carpeta explícita. */
  backgroundTests: boolean;
  exists?: (p: string) => boolean;
}

/** Devuelve la ruta del script si procede arrancar el servidor local, o null (y nunca una ruta fuera de las previstas). */
export function localServerScript(o: LocalServerOptions): string | null {
  if (o.platform !== "win32") return null;
  const exists = o.exists ?? existsSync;
  if (o.explicitDir) {
    const script = path.join(path.resolve(o.explicitDir), SCRIPT_NAME);
    return exists(script) ? script : null;
  }
  if (o.backendUrlEnv && o.backendUrlEnv.trim()) return null; // otra dirección configurada: no es asunto nuestro
  if (o.backgroundTests) return null;
  const script = path.join(o.documentsDir, "legado-digital", "backend", SCRIPT_NAME);
  return exists(script) ? script : null;
}

let child: ChildProcess | null = null;

/** Arranca el script oculto (sin ventana). Solo una vez por sesión de la app. */
export function startLocalServer(script: string): void {
  if (child) return;
  child = spawn("cmd.exe", ["/d", "/c", script], {
    cwd: path.dirname(script),
    windowsHide: true,
    detached: false,
    stdio: "ignore",
  });
  child.on("exit", () => {
    child = null;
  });
}

/** Para el servidor que arrancó la app (y sus procesos hijos). No hace nada si no lo arrancó ella. */
export function stopLocalServer(): void {
  if (!child?.pid) return;
  spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  child = null;
}

export function localServerStarted(): boolean {
  return child !== null;
}
