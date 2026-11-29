import { appendFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, protocol, safeStorage, session, shell } from "electron";

import { AppInfo, IPC } from "../shared/types";
import { localServerScript, localServerStarted, startLocalServer, stopLocalServer } from "./localServer";
import { checkBackend } from "./backend";
import { checkBreaches, checkLocal, PWNED_RANGE_URL, type RangeFetch } from "./passwordCheck";
import { APP_ORIGIN, APP_SCHEME, isTrustedSender, RENDERER_CSP, resolveAppFile } from "./protocol";
import { type FileAccess, Session } from "./session";
import { safeStorageBox, TokenStore } from "./tokenStore";

const BRAND_NAME = "Legado Digital";
const RENDERER_DIR = path.join(__dirname, "..", "..", "dist");
const ICON_PATH = path.join(__dirname, "..", "icon.png");
const BACKGROUND = "#F7F3EC";

// Solo en desarrollo: las pruebas usan una carpeta de datos temporal para no tocar el perfil real.
// La app instalada (empaquetada) ignora esta variable.
if (!app.isPackaged && process.env.LEGADO_USER_DATA_DIR) app.setPath("userData", process.env.LEGADO_USER_DATA_DIR);
// Solo en desarrollo: las pruebas abren la ventana fuera de la vista (ver createWindow). La app instalada lo ignora.
const BACKGROUND_TESTS = !app.isPackaged && process.env.LEGADO_E2E_BACKGROUND === "1";
// Bloqueo por inactividad: 10 minutos. Solo en desarrollo (pruebas) se puede acortar con LEGADO_LOCK_SECONDS.
// Bloqueos de Windows o suspensiones desde que se abrió la app. La interfaz lo consulta (solo invoke, nunca eventos).
let systemLocks = 0;
const LOCK_AFTER_SECONDS = (() => {
  const dev = Number(process.env.LEGADO_LOCK_SECONDS);
  return !app.isPackaged && Number.isFinite(dev) && dev >= 2 ? Math.floor(dev) : 600;
})();

// Debe registrarse antes de `ready`. Esquema propio y seguro en vez de file://.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } },
]);

// Sandbox en todos los procesos, también los que se crearan por error.
// Excepción: si se arranca explícitamente con --no-sandbox (solo contenedores de prueba como root,
// donde Chromium no puede arrancar de otro modo), enableSandbox() impediría abrir la app.
// Las ventanas siguen con `sandbox: true` en webPreferences en todos los casos.
if (!app.commandLine.hasSwitch("no-sandbox")) app.enableSandbox();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(start);
}

function start(): void {
  registerAppProtocol();
  hardenSession();
  registerIpc();
  if (app.isPackaged) Menu.setApplicationMenu(null);
  void maybeStartLocalServer();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const resolved = resolveAppFile(RENDERER_DIR, request.url);
    if (!resolved) return new Response("No existe.", { status: 404 });
    try {
      const data = await readFile(resolved.file);
      return new Response(data, {
        status: 200,
        headers: {
          "Content-Type": resolved.contentType,
          "Content-Security-Policy": RENDERER_CSP,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return new Response("No existe.", { status: 404 });
    }
  });
}

function hardenSession(): void {
  const ses = session.defaultSession;
  // Ningún permiso del navegador (cámara, notificaciones, ubicación...).
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
}

function registerIpc(): void {
  // El token vive solo aquí, cifrado con el almacén del sistema (SECURITY §6). El renderer nunca lo recibe.
  const store = new TokenStore(path.join(app.getPath("userData"), "session.bin"), safeStorageBox(safeStorage));
  const sessionApi = new Session(process.env.LEGADO_BACKEND_URL, store, undefined, { files: systemFiles() });

  /** Registra un canal que solo acepta mensajes de la página de la propia app. */
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      if (!isTrustedSender(event.senderFrame?.url)) throw new Error("Origen no permitido.");
      return fn(...args);
    });
  };

  handle(IPC.checkBackend, async () => {
    const status = await checkBackend(process.env.LEGADO_BACKEND_URL);
    // Mientras arranca el servidor que ha lanzado la app, se explica en vez de mostrar un fallo de conexión.
    if (status.kind === "unreachable" && localServerStarted()) {
      return { ...status, starting: true, message: "Preparando Legado Digital en este equipo. Tarda unos segundos la primera vez." };
    }
    return status;
  });
  handle(IPC.appInfo, (): AppInfo => ({ name: BRAND_NAME, version: app.getVersion(), platform: process.platform, lockAfterSeconds: LOCK_AFTER_SECONDS }));
  handle(IPC.authState, () => sessionApi.authState());
  handle(IPC.login, (email, password) => sessionApi.login(email, password));
  handle(IPC.loginMfa, (code) => sessionApi.loginMfa(code));
  handle(IPC.getMfa, () => sessionApi.getMfa());
  handle(IPC.mfaSetup, (current) => sessionApi.mfaSetup(current));
  handle(IPC.mfaConfirm, (code) => sessionApi.mfaConfirm(code));
  handle(IPC.mfaDisable, (current, code) => sessionApi.mfaDisable(current, code));
  handle(IPC.mfaNewBackupCodes, (current, code) => sessionApi.mfaNewBackupCodes(current, code));
  handle(IPC.cancelMfa, () => sessionApi.cancelMfa());
  handle(IPC.requestMfaRecovery, () => sessionApi.requestMfaRecovery());
  handle(IPC.cancelMfaRecovery, () => sessionApi.cancelMfaRecovery());
  handle(IPC.listMfaRecoveries, () => sessionApi.listMfaRecoveries());
  handle(IPC.decideMfaRecovery, (id, approve, evidence) => sessionApi.decideMfaRecovery(id, approve, evidence));
  handle(IPC.register, (email, name, password) => sessionApi.register(email, name, password));
  handle(IPC.recoverWithCode, (email, code, password) => sessionApi.recoverWithCode(email, code, password));
  handle(IPC.newRecoveryCode, (current) => sessionApi.newRecoveryCode(current));
  handle(IPC.verifyPassword, (password) => sessionApi.verifyPassword(password));
  handle(IPC.systemLockCount, () => systemLocks);
  handle(IPC.logout, () => sessionApi.logout());
  handle(IPC.getAccount, () => sessionApi.getAccount());
  handle(IPC.updateDisplayName, (name) => sessionApi.updateDisplayName(name));
  handle(IPC.changePassword, (current, next) => sessionApi.changePassword(current, next));
  handle(IPC.logoutAll, () => sessionApi.logoutAll());
  handle(IPC.requestEmailVerification, () => sessionApi.requestEmailVerification());
  handle(IPC.confirmEmailVerification, (code) => sessionApi.confirmEmailVerification(code));
  handle(IPC.listAlerts, (source) => sessionApi.listAlerts(source));
  handle(IPC.syncAlerts, () => sessionApi.syncAlerts());
  handle(IPC.getGuidance, () => sessionApi.getGuidance());
  handle(IPC.listGuidanceTasks, () => sessionApi.listGuidanceTasks());
  handle(IPC.addGuidanceTask, (topic) => sessionApi.addGuidanceTask(topic));
  handle(IPC.setGuidanceTaskStatus, (id, status) => sessionApi.setGuidanceTaskStatus(id, status));
  handle(IPC.deleteGuidanceTask, (id) => sessionApi.deleteGuidanceTask(id));
  handle(IPC.requestPasswordReset, (email) => sessionApi.requestPasswordReset(email));
  handle(IPC.confirmPasswordReset, (code, password) => sessionApi.confirmPasswordReset(code, password));
  handle(IPC.listInventory, (query) => sessionApi.listInventory(query));
  handle(IPC.createInventory, (input) => sessionApi.createInventory(input));
  handle(IPC.updateInventory, (id, changes) => sessionApi.updateInventory(id, changes));
  handle(IPC.deleteInventory, (id) => sessionApi.deleteInventory(id));
  handle(IPC.listActivity, () => sessionApi.listActivity());
  handle(IPC.listPeople, () => sessionApi.listPeople());
  handle(IPC.createPerson, (input) => sessionApi.createPerson(input));
  handle(IPC.updatePerson, (id, changes) => sessionApi.updatePerson(id, changes));
  handle(IPC.deletePerson, (id) => sessionApi.deletePerson(id));
  handle(IPC.invitePerson, (id) => sessionApi.invitePerson(id));
  handle(IPC.revokePerson, (id) => sessionApi.revokePerson(id));
  handle(IPC.lookupInvitation, (code) => sessionApi.lookupInvitation(code));
  handle(IPC.acceptInvitation, (code) => sessionApi.acceptInvitation(code));
  handle(IPC.declineInvitation, (code) => sessionApi.declineInvitation(code));
  handle(IPC.listTrustedBy, () => sessionApi.listTrustedBy());
  handle(IPC.listDocuments, () => sessionApi.listDocuments());
  handle(IPC.uploadDocument, (meta) => sessionApi.uploadDocument(meta));
  handle(IPC.updateDocument, (id, meta) => sessionApi.updateDocument(id, meta));
  handle(IPC.deleteDocument, (id) => sessionApi.deleteDocument(id));
  handle(IPC.downloadDocument, (id) => sessionApi.downloadDocument(id));
  handle(IPC.listPackages, () => sessionApi.listPackages());
  handle(IPC.getPackage, (id) => sessionApi.getPackage(id));
  handle(IPC.createPackage, (input) => sessionApi.createPackage(input));
  handle(IPC.updatePackage, (id, changes) => sessionApi.updatePackage(id, changes));
  handle(IPC.deletePackage, (id) => sessionApi.deletePackage(id));
  handle(IPC.getContinuity, () => sessionApi.getContinuity());
  handle(IPC.confirmActivity, () => sessionApi.confirmActivity());
  handle(IPC.setCheckinInterval, (days) => sessionApi.setCheckinInterval(days));
  handle(IPC.listReviewCases, () => sessionApi.listReviewCases());
  handle(IPC.takeCase, (id) => sessionApi.takeCase(id));
  handle(IPC.approveCase, (id, evidence) => sessionApi.approveCase(id, evidence));
  handle(IPC.rejectCase, (id) => sessionApi.rejectCase(id));
  handle(IPC.listReceived, () => sessionApi.listReceived());
  handle(IPC.unlockReceived, (id, code) => sessionApi.unlockReceived(id, code));
  handle(IPC.getReceived, (id) => sessionApi.getReceived(id));
  handle(IPC.downloadReceivedDocument, (g, d) => sessionApi.downloadReceivedDocument(g, d));
  handle(IPC.revealSecret, (id) => sessionApi.revealSecret(id));
  handle(IPC.saveTextFile, (name, text) => sessionApi.saveTextFile(name, text));
  handle(IPC.exportData, () => sessionApi.exportData());
  handle(IPC.previewPerson, (id) => sessionApi.previewPerson(id));
  handle(IPC.getReadiness, () => sessionApi.getReadiness());
  handle(IPC.downloadGuide, () => sessionApi.downloadGuide());
  handle(IPC.downloadReceivedGuide, (id) => sessionApi.downloadReceivedGuide(id));
  handle(IPC.getService, () => sessionApi.getService());
  handle(IPC.simulatePayment, () => sessionApi.simulatePayment());
  handle(IPC.activatePolicy, (code) => sessionApi.activatePolicy(code));
  handle(IPC.listPolicies, () => sessionApi.listPolicies());
  handle(IPC.createPolicy, (ref) => sessionApi.createPolicy(ref));
  // Contraseñas expuestas (SECURITY §6 ter): no pasa por el servidor de Legado ni se escribe en ningún registro.
  handle(IPC.checkPasswordLocal, (password) => checkLocal(password));
  handle(IPC.checkPasswordBreaches, (password) => checkBreaches(password, { fetch: pwnedFixtureFetch() }));
}

/**
 * Solo en desarrollo (pruebas de ventana): con LEGADO_PWNED_FIXTURE_DIR, la respuesta de rango se lee de
 * `<carpeta>/<PREFIJO>.txt` (construida a mano) en vez de pedirse a internet, y se anota qué se habría enviado
 * en `peticiones.jsonl`. Si no hay archivo para ese prefijo, se comporta como sin conexión. La app instalada lo ignora.
 */
function pwnedFixtureFetch(): RangeFetch | undefined {
  const dir = !app.isPackaged ? process.env.LEGADO_PWNED_FIXTURE_DIR : undefined;
  if (!dir) return undefined;
  return async (url, init) => {
    await appendFile(path.join(dir, "peticiones.jsonl"), JSON.stringify({ url, headers: init.headers, redirect: init.redirect }) + "\n");
    const prefix = url.slice(PWNED_RANGE_URL.length);
    if (!/^[0-9A-F]{5}$/.test(prefix)) throw new Error("Prefijo no válido.");
    const body = await readFile(path.join(dir, `${prefix}.txt`), "utf8");
    return { ok: true, status: 200, text: async () => body };
  };
}

/**
 * Archivos del equipo con los diálogos del sistema: la persona elige qué subir y dónde guardar.
 * El renderer no puede leer ni escribir archivos; solo pide «sube» o «descarga».
 */
function systemFiles(): FileAccess {
  const parent = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  return {
    async pickFile(maxBytes) {
      const result = await dialog.showOpenDialog(parent(), {
        title: "Elegir un documento",
        properties: ["openFile"],
        filters: [{ name: "Documentos (PDF, TXT, JPG, PNG)", extensions: ["pdf", "txt", "jpg", "jpeg", "png"] }],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      const file = result.filePaths[0];
      const info = await stat(file);
      if (!info.isFile()) return null;
      if (info.size > maxBytes) return "too_large";
      return { name: path.basename(file), data: await readFile(file) };
    },
    async saveFile(suggestedName, data) {
      const safe = suggestedName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "documento";
      const result = await dialog.showSaveDialog(parent(), {
        title: "Guardar el documento",
        defaultPath: path.join(app.getPath("downloads"), safe),
      });
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, data);
      return true;
    },
  };
}

// Reglas para cualquier contenido web que se cree (ventanas, webviews).
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith(APP_ORIGIN + "/")) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!url.startsWith(APP_ORIGIN + "/")) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    // Los enlaces https se abren en el navegador del sistema; nada se abre dentro de la app.
    // En las pruebas en segundo plano (solo desarrollo) se anota en vez de abrir el navegador de quien usa el equipo.
    if (url.startsWith("https://")) {
      if (BACKGROUND_TESTS) ((globalThis as { __enlacesExternos?: string[] }).__enlacesExternos ??= []).push(url);
      else void shell.openExternal(url);
    }
    return { action: "deny" };
  });
});

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 640,
    minHeight: 480,
    title: BRAND_NAME,
    icon: ICON_PATH,
    backgroundColor: BACKGROUND,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  if (BACKGROUND_TESTS) {
    // Pruebas automáticas: la ventana existe y se pinta, pero fuera de la pantalla, sin icono en la barra de tareas
    // y sin quitar el foco a lo que esté haciendo la persona.
    win.setSkipTaskbar(true);
    win.setPosition(-32000, -32000);
    win.once("ready-to-show", () => win.showInactive());
  } else {
    win.once("ready-to-show", () => win.show());
  }
  void win.loadURL(`${APP_ORIGIN}/index.html`);
  // Si Windows bloquea la pantalla o el equipo se suspende, la app se bloquea también (la interfaz lo consulta).
  const lockNow = () => {
    systemLocks += 1;
  };
  powerMonitor.on("lock-screen", lockNow);
  powerMonitor.on("suspend", lockNow);
  win.on("closed", () => {
    powerMonitor.off("lock-screen", lockNow);
    powerMonitor.off("suspend", lockNow);
  });
}

/**
 * Si no responde ningún servidor y existe la instalación local del proyecto, se arranca sin ventana. La interfaz
 * vuelve a comprobar la conexión cada pocos segundos mientras no la hay, así que entra sola cuando está listo.
 */
async function maybeStartLocalServer(): Promise<void> {
  const script = localServerScript({
    platform: process.platform,
    backendUrlEnv: process.env.LEGADO_BACKEND_URL,
    explicitDir: process.env.LEGADO_LOCAL_SERVER_DIR,
    documentsDir: app.getPath("documents"),
    backgroundTests: BACKGROUND_TESTS,
  });
  if (!script) return;
  const status = await checkBackend(process.env.LEGADO_LOCAL_SERVER_DIR ? undefined : process.env.LEGADO_BACKEND_URL);
  if (status.kind === "unreachable") startLocalServer(script);
}

app.on("will-quit", () => stopLocalServer());

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
