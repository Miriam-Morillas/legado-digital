// T14, T01 (interfaz), M05, M08: la app abre en su ventana, gestiona la desconexión del backend y permite
// crear una cuenta, gestionar el inventario, cerrar y reabrir la app con la sesión y los datos intactos, y salir.
// Uso: pnpm run test:e2e  (en Linux sin pantalla: xvfb-run -a pnpm run test:e2e)
// Necesita el backend preparado en ../backend (.venv y PostgreSQL); ver ../README.md. Crea una cuenta ficticia
// nueva en cada ejecución (e2e-<fecha>@e2e.legado.test) y usa una carpeta de datos temporal para la app.
// Variables opcionales: BACKEND_PYTHON (intérprete del backend), E2E_SCREENSHOTS (carpeta de capturas).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, manage, startBackend, stopBackend } from "./helpers.mjs";

// Base de datos propia de esta prueba (creada de cero): no deja cuentas de prueba en la de la demo.
const testDb = freshTestDatabase("legado_e2e_ventana");

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, "../..");
const shots = process.env.E2E_SCREENSHOTS ?? path.join(here, "output");
mkdirSync(shots, { recursive: true });
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-"));
const sessionFile = path.join(userData, "session.bin");

// Contraseñas inventadas para revisar (no son de nadie) y sus respuestas de rango, hechas a mano con su SHA-1.
const pwnedDir = mkdtempSync(path.join(tmpdir(), "legado-pwned-"));
const PW_LEAKED = "frase-inventada-filtrada-e2e";
const PW_CLEAN = "frase-inventada-sin-coincidencias-e2e";
const PW_OFFLINE = "frase-inventada-sin-conexion-e2e";
const sha1 = (text) => createHash("sha1").update(text).digest("hex").toUpperCase();
const padding = (n) => Array.from({ length: n }, (_, i) => `${(i + 1).toString(16).toUpperCase().padStart(35, "F")}:0`);
// La de «sin coincidencias» lleva su propio sufijo como relleno (recuento 0), que no debe contar.
writeFileSync(path.join(pwnedDir, `${sha1(PW_LEAKED).slice(0, 5)}.txt`), [...padding(3), `${sha1(PW_LEAKED).slice(5)}:42`, "0".repeat(35) + ":7"].join("\r\n"));
writeFileSync(path.join(pwnedDir, `${sha1(PW_CLEAN).slice(0, 5)}.txt`), [...padding(3), `${sha1(PW_CLEAN).slice(5)}:0`, "0".repeat(35) + ":7"].join("\r\n"));
// Para PW_OFFLINE no hay archivo: la app se comporta como sin conexión.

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

async function launch(backendUrl) {
  // Como root (contenedores de CI) Chromium exige --no-sandbox, que desactiva el sandbox del sistema operativo.
  // Con un usuario normal no se añade y el sandbox del SO sigue activo. El sandbox de Electron (webPreferences) no cambia.
  const args = [desktopDir];
  if (process.getuid?.() === 0) args.unshift("--no-sandbox");
  const app = await electron.launch({
    executablePath: require("electron"),
    args,
    // Por defecto la ventana se abre fuera de la vista y sin quitar el foco. E2E_SHOW=1 la muestra normal.
    env: {
      ...process.env,
      LEGADO_BACKEND_URL: backendUrl,
      LEGADO_USER_DATA_DIR: userData,
      LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1",
      // Respuestas de rango de Pwned Passwords construidas a mano: la prueba no se conecta a internet.
      LEGADO_PWNED_FIXTURE_DIR: pwnedDir,
    },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  return { app, page };
}

async function waitKind(page, kind, timeout = 10_000) {
  await page.waitForFunction(
    (k) => document.querySelector('[data-testid="backend-status"]')?.getAttribute("data-kind") === k,
    kind,
    { timeout },
  );
}

const heading = (page) => page.locator("main h1");

const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const email = `e2e-${Date.now()}@e2e.legado.test`;
const password = "clave-de-prueba-e2e-larga";
let recoveryCode = "";
const newPassword = "otra-clave-e2e-recuperada";
const inviteeEmail = `e2e-invitado-${Date.now()}@e2e.legado.test`;
let inviteCode = "";
const mailbox = path.resolve(desktopDir, "../backend/var/correo-desarrollo");

/** Último mensaje del buzón de desarrollo dirigido a `to` que contiene `marker`. */
function readMailboxFor(to, marker) {
  const files = existsSync(mailbox) ? readdirSync(mailbox).map((f) => path.join(mailbox, f)) : [];
  const found = files
    .map((f) => ({ f, text: readFileSync(f, "utf8") }))
    .filter(({ text }) => text.includes(`To: ${to}`) && text.includes(marker))
    .sort((a, b) => statSync(a.f).mtimeMs - statSync(b.f).mtimeMs)
    .pop();
  assert.ok(found, `no hay mensaje para ${to} en el buzón de desarrollo`);
  return found.text;
}
let backend;
let { app, page } = await launch(url);

try {
  await step("abre una ventana propia con el título y el icono de la marca", async () => {
    assert.equal(await page.title(), "Legado Digital");
    // La ventana se crea oculta y se muestra en «ready-to-show» (tras el primer pintado), que puede llegar
    // después de domcontentloaded. En Windows ese margen es visible, así que se espera hasta 10 s.
    let info;
    for (const deadline = Date.now() + 10_000; ; await new Promise((r) => setTimeout(r, 100))) {
      info = await app.evaluate(({ BrowserWindow }) => {
        const all = BrowserWindow.getAllWindows();
        return { count: all.length, visible: all[0].isVisible(), url: all[0].webContents.getURL() };
      });
      if (info.visible || Date.now() > deadline) break;
    }
    assert.deepEqual(info, { count: 1, visible: true, url: "app://legado/index.html" });
    assert.equal(await page.locator("header img").evaluate((img) => img.complete && img.naturalWidth > 0), true);
  });

  await step("sin backend muestra un error útil y no una pantalla en blanco", async () => {
    await waitKind(page, "unreachable");
    const text = await page.locator('[data-testid="backend-status"]').innerText();
    assert.match(text, /No hay conexión con el servidor/);
    assert.ok(text.includes(url), "el mensaje incluye la dirección consultada");
    assert.match(text, /está en marcha/);
    await page.screenshot({ path: path.join(shots, "1-sin-backend.png") });
  });

  await step("el renderer está aislado (sin Node, puente con operaciones concretas, sandbox)", async () => {
    const r = await page.evaluate(() => ({
      require: typeof globalThis.require,
      process: typeof globalThis.process,
      bridge: Object.keys(window.legado ?? {}).sort(),
      frozen: Object.isFrozen(window.legado),
    }));
    assert.equal(r.require, "undefined");
    assert.equal(r.process, "undefined");
    assert.equal(r.frozen, true);
    // Superficie del puente: cada operación nueva debe declararse aquí a propósito (incluida la verificación en dos pasos)
    assert.deepEqual(r.bridge, [
      "acceptInvitation", "activatePolicy", "addGuidanceTask", "appInfo", "approveCase", "authState", "cancelMfa",
      "cancelMfaRecovery", "changePassword", "checkBackend", "confirmActivity", "confirmEmailVerification", "confirmPasswordReset", "createInventory",
      "createPackage", "createPerson", "createPolicy", "decideMfaRecovery", "declineInvitation", "deleteDocument",
      "deleteGuidanceTask", "deleteInventory", "deletePackage", "deletePerson", "downloadDocument", "downloadGuide",
      "downloadReceivedDocument", "downloadReceivedGuide", "exportData", "getAccount", "getContinuity", "getGuidance",
      "getMfa", "getPackage", "getReadiness", "getReceived", "getService", "invitePerson", "listActivity", "listAlerts",
      "listDocuments", "listGuidanceTasks", "listInventory", "listMfaRecoveries", "listPackages", "listPeople",
      "listPolicies", "listReceived", "listReviewCases", "listTrustedBy", "login", "loginMfa", "logout", "logoutAll", "requestEmailVerification",
      "lookupInvitation", "mfaConfirm", "mfaDisable", "mfaNewBackupCodes", "mfaSetup", "newRecoveryCode", "previewPerson",
      "recoverWithCode", "register", "rejectCase", "requestMfaRecovery", "requestPasswordReset", "revealSecret",
      "revokePerson", "saveTextFile", "setCheckinInterval", "setGuidanceTaskStatus", "simulatePayment", "syncAlerts",
      "systemLockCount", "takeCase", "unlockReceived", "updateDisplayName", "updateDocument", "updateInventory",
      "updatePackage", "updatePerson", "uploadDocument", "verifyPassword",
      // Contraseñas expuestas (SECURITY §6 ter): lista local y Pwned Passwords por rango, en el proceso principal
      "checkPasswordBreaches", "checkPasswordLocal",
    ].sort());
    const prefs = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    assert.equal(prefs.nodeIntegration, false);
    assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.sandbox, true);
    assert.equal(prefs.webSecurity, true);
  });

  await step("la CSP impide que la interfaz hable con la red por su cuenta", async () => {
    const blocked = await page.evaluate(async (u) => {
      try {
        await fetch(u + "/api/v1/health/");
        return false;
      } catch {
        return true;
      }
    }, url);
    assert.equal(blocked, true);
  });

  await step("con el teclado se llega al botón Reintentar", async () => {
    let label = "";
    for (let i = 0; i < 4 && label !== "Reintentar ahora"; i++) {
      await page.keyboard.press("Tab");
      label = await page.evaluate(() => document.activeElement?.textContent ?? "");
    }
    assert.equal(label, "Reintentar ahora");
  });

  await step("con el backend en marcha se conecta y pide iniciar sesión", async () => {
    backend = await startBackend(port, testDb);
    await page.keyboard.press("Enter");
    await waitKind(page, "ok");
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    assert.match(await page.locator('[data-testid="backend-status"]').innerText(), /Conectado/);
    await page.screenshot({ path: path.join(shots, "2-iniciar-sesion.png") });
  });

  await step("rechaza credenciales incorrectas con un mensaje claro", async () => {
    await page.getByLabel(/^Correo electrónico/).fill("nadie@e2e.legado.test");
    await page.getByLabel(/^Contraseña/).fill("no-es-la-clave-buena");
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("alert").filter({ hasText: "Correo o contraseña incorrectos" }).waitFor();
  });

  await step("crear una cuenta valida la contraseña y entra en «Mi legado»", async () => {
    await page.getByRole("button", { name: "Es mi primera vez" }).click();
    await page.getByLabel(/^Nombre visible/).fill("Prueba E2E");
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill("corta");
    await page.getByLabel(/^Repite la contraseña/).fill("corta");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await page.getByText(/demasiado corta|al menos 12/i).first().waitFor();
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByLabel(/^Repite la contraseña/).fill(password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    // Código de recuperación: se muestra una vez y no se puede seguir sin confirmar que se ha guardado
    const panel = page.getByTestId("recovery-code");
    await panel.waitFor();
    recoveryCode = (await panel.locator("code").innerText()).trim();
    assert.match(recoveryCode, /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    assert.equal(await page.getByRole("button", { name: "Continuar" }).isDisabled(), true);
    await page.getByLabel("Lo he guardado en un lugar seguro").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
    assert.match(await page.getByTestId("current-user").innerText(), /Prueba E2E/);
    // Bienvenida para una cuenta vacía: el botón abre directamente el primer formulario
    await page.getByTestId("welcome").waitFor();
    await page.getByTestId("guide").getByText(/^[01] de 6 pasos completados$/).waitFor();
    await page.getByRole("button", { name: "Empezar mi plan" }).click();
    await page.locator("form.form--panel").waitFor();
    await page.keyboard.press("Escape");
    await page.getByText("Todavía no has añadido nada.").waitFor();
    const nav = await page.getByRole("navigation", { name: "Apartados" }).getByRole("button").allInnerTexts();
    assert.deepEqual(nav.slice(0, 4), ["Mi legado", "Personas de confianza", "Documentos", "Actividad"]);
  });

  await step("añade un elemento al inventario (con validación) y aparece en la lista", async () => {
    await page.getByRole("button", { name: "Añadir elemento" }).click();
    const form = page.locator("form.form--panel");
    await form.getByLabel(/^Nombre/).fill("");
    await form.getByRole("button", { name: "Añadir" }).click();
    await form.getByText("Escribe un nombre.").waitFor();
    await form.getByLabel(/^Nombre/).fill("Álbum de fotos E2E");
    await form.getByLabel(/^Categoría/).selectOption("fotografias");
    await form.getByLabel("Conservar").check();
    await form.getByLabel(/^Responsable/).fill("Luis");
    await form.getByLabel(/^Instrucciones/).fill("Descargar las carpetas y compartirlas.");
    await form.getByLabel(/^Dónde está el acceso/).fill("contraseña: 1234");
    await form.getByRole("button", { name: "Añadir" }).click();
    await form.getByText(/Parece que incluye una contraseña/).waitFor();
    await form.getByLabel(/^Dónde está el acceso/).fill("En el gestor de contraseñas, carpeta Familia.");
    await form.getByRole("button", { name: "Añadir" }).click();
    await page.getByRole("status").filter({ hasText: "«Álbum de fotos E2E» añadido." }).waitFor();
    const items = page.getByTestId("inventory-item");
    const waitItems = (n) => page.waitForFunction((k) => document.querySelectorAll('[data-testid="inventory-item"]').length === k, n);
    await waitItems(1); // la lista se recarga justo después de guardar
    assert.match(await items.first().innerText(), /Fotografías y vídeos[\s\S]*Conservar[\s\S]*Luis/);
    await page.getByRole("button", { name: "Añadir elemento" }).click();
    await form.getByLabel(/^Nombre/).fill("Correo personal E2E");
    await form.getByLabel(/^Categoría/).selectOption("correo");
    await form.getByRole("button", { name: "Añadir" }).click();
    await page.getByRole("status").filter({ hasText: "«Correo personal E2E» añadido." }).waitFor();
    await waitItems(2);
    await page.screenshot({ path: path.join(shots, "3-mi-legado.png") });
  });

  await step("busca, filtra y edita", async () => {
    await page.locator("main").getByRole("searchbox", { name: "Buscar" }).fill("álbum");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 1);
    await page.locator("main").getByRole("searchbox", { name: "Buscar" }).fill("");
    await page.locator("main").getByRole("search").getByLabel("Categoría").selectOption("correo");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 1);
    await page.getByRole("button", { name: "Editar Correo personal E2E" }).click();
    await page.locator("form.form--panel").getByLabel("Solicitar el cierre").check();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.getByRole("status").filter({ hasText: "Cambios guardados" }).waitFor();
    await page.getByTestId("inventory-item").filter({ hasText: "Solicitar el cierre" }).waitFor(); // tras recargar la lista
    await page.locator("main").getByRole("search").getByLabel("Categoría").selectOption("");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 2);
  });

  await step("búsqueda general de la barra superior: inventario y personas, y lleva al apartado", async () => {
    const general = page.getByRole("searchbox", { name: "Buscar en tu legado" });
    await general.fill("correo personal");
    const panel = page.locator(".search__panel");
    await panel.getByRole("button", { name: /Correo personal E2E/ }).waitFor();
    await general.fill("zzz-sin-resultados");
    await panel.getByText("Sin resultados").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await panel.isHidden(), true, "Escape cierra los resultados");
    await general.fill("");
  });

  await step("el token nunca llega a la interfaz y se guarda cifrado en el equipo", async () => {
    const leaked = await page.evaluate(() => {
      const all = document.documentElement.outerHTML + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
      return /ld_[0-9a-f]{20,}/.test(all);
    });
    assert.equal(leaked, false);
    assert.ok(existsSync(sessionFile), "hay sesión guardada");
    assert.equal(/ld_[0-9a-f]{20,}/.test(readFileSync(sessionFile).toString("latin1")), false, "el archivo no contiene el token en claro");
  });

  await step("al cerrar y reabrir la app la sesión y los datos siguen ahí (persistencia)", async () => {
    await app.close();
    ({ app, page } = await launch(url));
    await page.getByRole("heading", { name: "Mi legado" }).waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 2);
    assert.match(await page.getByTestId("current-user").innerText(), /Prueba E2E/);
  });

  await step("eliminar pide confirmación", async () => {
    await page.getByRole("button", { name: "Eliminar Álbum de fotos E2E" }).click();
    await page.getByText("¿Eliminar «Álbum de fotos E2E»? No se puede deshacer.").waitFor();
    await page.getByRole("button", { name: "Cancelar" }).click();
    assert.equal(await page.getByTestId("inventory-item").count(), 2);
    await page.getByRole("button", { name: "Eliminar Álbum de fotos E2E" }).click();
    await page.getByRole("button", { name: "Sí, eliminar" }).click();
    await page.getByRole("status").filter({ hasText: "eliminado" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 1);
  });

  await step("«Actividad»: «Estoy bien» confirma y el historial no muestra contenido", async () => {
    await page.getByRole("button", { name: "Actividad", exact: true }).click();
    await page.getByRole("heading", { name: "Actividad" }).waitFor();
    const card = page.getByTestId("checkin");
    assert.match(await card.innerText(), /Comprobación de actividad[\s\S]*Próxima comprobación[\s\S]*nunca entrega nada/);
    await page.getByLabel("Plazo entre comprobaciones").selectOption("7");
    await page.getByRole("status").filter({ hasText: "cada 7 días" }).waitFor();
    await page.getByRole("button", { name: "Estoy bien · Confirmar actividad" }).click();
    await page.getByRole("status").filter({ hasText: "Gracias" }).waitFor();
    await page.getByRole("list", { name: "Historial" }).getByText("Has confirmado que estás bien").waitFor();
    const text = await page.getByRole("list", { name: "Historial" }).innerText();
    assert.match(text, /Cuenta creada/);
    assert.match(text, /Elemento de Mi legado eliminado/);
    assert.doesNotMatch(text, /Álbum/);
    await page.screenshot({ path: path.join(shots, "4-actividad.png") });
  });

  await step("sube un documento, se guarda cifrado y se descarga idéntico", async () => {
    // Los diálogos nativos no se pueden pulsar desde la prueba: se sustituyen en el proceso principal.
    const fake = path.join(userData, "fake.pdf");
    writeFileSync(fake, "esto no es un PDF de verdad");
    const marker = `Carta para Luis ${Date.now()} con acentos: «árbol»`;
    const letter = path.join(userData, "carta.txt");
    writeFileSync(letter, marker);
    const saved = path.join(userData, "descargada.txt");
    const pick = (file) =>
      app.evaluate(({ dialog }, f) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
      }, file);
    await app.evaluate(({ dialog }, out) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, saved);

    await page.getByRole("button", { name: "Documentos", exact: true }).click();
    await page.getByText("Todavía no has subido ningún documento.").waitFor();
    await page.getByRole("button", { name: "Subir documento" }).click();
    const form = page.locator("form.form--panel");
    await pick(fake);
    await form.getByRole("button", { name: "Elegir archivo y subir" }).click();
    await form.getByText(/no corresponde a su extensión/).waitFor(); // el servidor mira el contenido real
    await pick(letter);
    await form.getByLabel(/^Título/).fill("Carta para Luis");
    await form.getByRole("button", { name: "Elegir archivo y subir" }).click();
    await page.getByRole("status").filter({ hasText: "subido y guardado cifrado" }).waitFor();
    const item = page.getByTestId("document");
    assert.match(await item.innerText(), /Carta para Luis[\s\S]*TXT[\s\S]*Cifrado[\s\S]*carta\.txt/);

    // En el disco del servidor solo hay bytes cifrados
    const docsDir = path.resolve(desktopDir, "../backend/var/documentos");
    const newest = readdirSync(docsDir).map((f) => path.join(docsDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
    const stored = readFileSync(newest);
    assert.equal(stored.subarray(0, 4).toString(), "LDE1");
    assert.equal(stored.includes(Buffer.from(marker)), false);

    await page.getByRole("button", { name: "Descargar Carta para Luis" }).click();
    await page.getByRole("status").filter({ hasText: "guardado en tu equipo" }).waitFor();
    assert.equal(readFileSync(saved, "utf8"), marker);
    await page.screenshot({ path: path.join(shots, "5-documentos.png") });

    await page.getByRole("button", { name: "Editar Carta para Luis" }).click();
    await form.getByLabel(/^Título/).fill("Carta para Luis (revisada)");
    await form.getByRole("button", { name: "Guardar cambios" }).click();
    await item.filter({ hasText: "Carta para Luis (revisada)" }).waitFor();
    await page.getByRole("button", { name: "Eliminar Carta para Luis (revisada)" }).click();
    await page.getByRole("button", { name: "Sí, eliminar" }).click();
    await page.getByText("Todavía no has subido ningún documento.").waitFor();
    assert.equal(existsSync(newest), false, "el archivo cifrado se borra del servidor");
  });

  await step("añade una persona de confianza y le envía la invitación", async () => {
    // La persona invitada tiene su propia cuenta (creada aquí directamente en la API).
    const reg = await fetch(`${url}/api/v1/auth/register/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteeEmail, display_name: "Luis E2E", password }),
    });
    assert.equal(reg.status, 201);
    await page.getByRole("button", { name: "Personas de confianza", exact: true }).click();
    await page.getByRole("heading", { name: "Personas de confianza" }).waitFor();
    await page.getByText("Todavía no has añadido a nadie.").waitFor();
    await page.getByRole("button", { name: "Añadir persona" }).click();
    const form = page.locator("form.form--panel");
    await form.getByLabel(/^Nombre/).fill("Luis E2E");
    await form.getByLabel(/^Relación/).fill("Hijo");
    await form.getByLabel(/^Correo/).fill(email); // el propio correo: se rechaza
    await form.getByRole("button", { name: "Añadir" }).click();
    await form.getByText("No puedes añadirte a ti mismo").waitFor();
    await form.getByLabel(/^Correo/).fill(inviteeEmail);
    await form.getByLabel(/Puede recibir paquetes/).check();
    await form.getByRole("button", { name: "Añadir" }).click();
    const person = page.getByTestId("person");
    await person.filter({ hasText: "Sin invitar" }).waitFor();
    assert.match(await person.innerText(), /Hijo[\s\S]*Puede recibir paquetes/);
    await page.getByRole("button", { name: "Enviar invitación a Luis E2E" }).click();
    await person.filter({ hasText: "Invitación enviada" }).waitFor();
    // El código aparece en pantalla para pasarlo (y, en la demo, también en el buzón de desarrollo)
    const panel = page.getByTestId("invitation-code");
    await panel.waitFor();
    const message = readMailboxFor(inviteeEmail, "Código de invitación:");
    inviteCode = message.split("Código de invitación:")[1].trim().split(/\s+/)[0];
    assert.match(inviteCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal((await panel.locator("code").innerText()).trim(), inviteCode);
    await panel.getByRole("button", { name: "Hecho" }).click();
    await page.screenshot({ path: path.join(shots, "5-personas.png") });
  });

  await step("prepara un paquete para esa persona, ve lo que recibiría y protege lo incluido", async () => {
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("navigation", { name: "Partes de Mi legado" }).getByRole("button", { name: "Paquetes" }).click();
    await page.getByText("Todavía no has preparado ningún paquete.").waitFor();
    await page.getByRole("button", { name: "Preparar paquete" }).click();
    const form = page.locator("form.form--panel");
    await form.getByRole("textbox", { name: "Título (obligatorio)" }).fill("Para Luis E2E");
    await form.getByLabel(/^Para/).selectOption({ label: "Luis E2E (invitación enviada)" });
    await form.getByLabel(/^Mensaje/).fill("Luis, el correo personal hay que cerrarlo. Gracias por todo.");
    await form.getByLabel(/Correo personal E2E/).check();
    await form.getByRole("button", { name: "Preparar" }).click();
    await page.getByRole("status").filter({ hasText: "Paquete «Para Luis E2E» preparado." }).waitFor();
    const pkg = page.getByTestId("package");
    assert.match(await pkg.innerText(), /Para Luis E2E[\s\S]*1 instrucción[\s\S]*Con mensaje[\s\S]*aún no ha aceptado/);
    await page.getByRole("button", { name: "Ver lo que recibiría: Para Luis E2E" }).click();
    const preview = page.getByTestId("package-preview");
    assert.match(await preview.innerText(), /no tiene acceso a nada de esto[\s\S]*el correo personal hay que cerrarlo[\s\S]*Correo personal E2E/);
    await page.screenshot({ path: path.join(shots, "6-paquete.png") });
    await preview.getByRole("button", { name: "Cerrar" }).click();
    // Lo que está en un paquete no se puede borrar sin quitarlo antes
    await page.getByRole("navigation", { name: "Partes de Mi legado" }).getByRole("button", { name: "Inventario" }).click();
    await page.getByRole("button", { name: "Eliminar Correo personal E2E" }).click();
    await page.getByRole("button", { name: "Sí, eliminar" }).click();
    await page.getByRole("status").filter({ hasText: "está en el paquete «Para Luis E2E»" }).waitFor();
    assert.equal(await page.getByTestId("inventory-item").count(), 1);
  });

  await step("la guía de inicio de «Mi legado» refleja lo hecho y lleva a cada paso", async () => {
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    const guide = page.getByTestId("guide");
    await guide.getByText(/de 6 pasos completados/).waitFor();
    const text = await guide.innerText();
    assert.match(await guide.locator("li").first().innerText(), /Haz tu inventario[\s\S]*Hecho/); // ya hay elementos
    assert.match(text, /\d+ paquetes?/); // el paquete preparado en el paso anterior
    // El progreso sale del estado real y coincide con el texto
    const done = Number((await guide.getByText(/de 6 pasos completados/).innerText()).split(" ")[0]);
    assert.equal(Number(await guide.getByRole("progressbar").getAttribute("aria-valuenow")), done);
    assert.equal(await guide.locator(".step-state--hecho").count(), done);
    // Sin etiqueta «Demo» en el encabezado (decisión de la persona responsable, 27-11-2026); el aviso va en el pie
    assert.equal(await page.locator("header").getByText(/Demo/).count(), 0);
    // Los pasos hechos son compactos (acción como enlace) y los pendientes conservan su botón
    assert.equal(await guide.locator(".guide__step--hecho .btn--link").count(), done);
    assert.equal(await guide.locator(".guide__step:not(.guide__step--hecho) .btn--secondary").count(), 6 - done);
    // «Cómo funciona» sigue disponible, plegado
    await guide.getByText("Cómo funciona").click();
    await guide.getByText(/Mientras confirmes que estás bien, nadie recibe nada/).waitFor();
    // Cada botón lleva a su sitio: a otro apartado o a una pestaña de «Mi legado»
    await guide.getByRole("button", { name: "Añadir una persona" }).click();
    await page.getByRole("heading", { name: "Personas de confianza", level: 1 }).waitFor();
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByTestId("guide").getByRole("button", { name: "Ver qué falta" }).click();
    await page.getByRole("heading", { name: "Preparación del plan", level: 1 }).waitFor();
    await page.getByRole("navigation", { name: "Partes de Mi legado" }).getByRole("button", { name: "Inventario" }).click();
  });

  await step("cerrar sesión borra la sesión del equipo y no vuelve a entrar sola", async () => {
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    assert.equal(existsSync(sessionFile), false);
    await app.close();
    ({ app, page } = await launch(url));
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 15_000 });
  });

  await step("la persona invitada acepta con su cuenta y no ve nada del legado", async () => {
    await page.getByLabel(/^Correo electrónico/).fill(inviteeEmail);
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
    await page.getByText("Todavía no has añadido nada.").waitFor(); // su propio legado, vacío: nada de la titular
    await page.getByRole("button", { name: "Invitaciones recibidas" }).click();
    await page.getByLabel(/^Código de invitación/).fill("AAAA-BBBB-CCCC");
    await page.getByRole("button", { name: "Ver la invitación" }).click();
    await page.getByRole("alert").filter({ hasText: "no es válido para esta cuenta" }).waitFor();
    await page.getByLabel(/^Código de invitación/).fill(inviteCode.toLowerCase());
    await page.getByRole("button", { name: "Ver la invitación" }).click();
    const preview = page.getByTestId("invitation-preview");
    await preview.getByRole("heading", { name: "Invitación de Prueba E2E" }).waitFor();
    assert.match(await preview.innerText(), /Hijo[\s\S]*no te da acceso a su legado/);
    assert.doesNotMatch(await preview.innerText(), /Álbum|Correo personal/);
    await page.screenshot({ path: path.join(shots, "6-invitacion.png") });
    await preview.getByRole("button", { name: "Aceptar" }).click();
    await page.getByRole("status").filter({ hasText: "Has aceptado la invitación de Prueba E2E" }).waitFor();
    await page.getByTestId("trusted-by").filter({ hasText: "Prueba E2E" }).waitFor();
    await page.getByRole("button", { name: "Personas de confianza", exact: true }).click();
    await page.getByText("Todavía no has añadido a nadie.").waitFor();
    // El paquete preparado para Luis no aparece en ningún sitio de su cuenta
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("navigation", { name: "Partes de Mi legado" }).getByRole("button", { name: "Paquetes" }).click();
    await page.getByText("Todavía no has preparado ningún paquete.").waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /Para Luis E2E|correo personal hay que cerrarlo/);
    // Sin una entrega aprobada no hay nada en «Paquetes recibidos»
    await page.getByRole("button", { name: "Paquetes recibidos", exact: true }).click();
    await page.getByText("No has recibido ningún paquete.").waitFor();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
  });

  await step("recupera la contraseña con el código del buzón de desarrollo y entra con la nueva", async () => {
    const mailbox = path.resolve(desktopDir, "../backend/var/correo-desarrollo");
    const before = new Set(existsSync(mailbox) ? readdirSync(mailbox) : []);
    await page.getByRole("button", { name: "He olvidado mi contraseña" }).click();
    await page.getByLabel(/^Correo de tu cuenta/).fill(email);
    await page.getByRole("button", { name: "Enviar el código" }).click();
    await page.getByRole("heading", { name: "Escribir el código de recuperación" }).waitFor();
    await page.getByRole("status").filter({ hasText: "buzón de desarrollo" }).waitFor();
    const fresh = readdirSync(mailbox).filter((f) => !before.has(f));
    const message = fresh.map((f) => readFileSync(path.join(mailbox, f), "utf8")).find((m) => m.includes(email));
    assert.ok(message, "el mensaje está en el buzón de desarrollo");
    const code = message.split("Código de recuperación:")[1].trim().split(/\s+/)[0];
    await page.getByLabel(/^Código de recuperación/).fill(code);
    await page.getByLabel(/^Contraseña nueva/).fill(newPassword);
    await page.getByLabel(/^Repite la contraseña nueva/).fill(newPassword);
    await page.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    await page.getByRole("status").filter({ hasText: "Contraseña cambiada" }).waitFor();
    // La contraseña antigua ya no sirve.
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("alert").filter({ hasText: "Correo o contraseña incorrectos" }).waitFor();
  });

  await step("vuelve a entrar con la cuenta creada (correo en mayúsculas)", async () => {
    await page.getByLabel(/^Correo electrónico/).fill(email.toUpperCase());
    await page.getByLabel(/^Contraseña/).fill(newPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="inventory-item"]').length === 1);
  });

  await step("la titular ve que ha aceptado y puede revocarla con confirmación", async () => {
    await page.getByRole("button", { name: "Personas de confianza", exact: true }).click();
    const person = page.getByTestId("person");
    await person.filter({ hasText: "Ha aceptado" }).waitFor();
    assert.match(await person.innerText(), /No tiene acceso a tu legado/);
    await page.getByRole("button", { name: "Revocar a Luis E2E" }).click();
    await page.getByRole("button", { name: "Sí, revocar" }).click();
    await person.filter({ hasText: "Revocada" }).waitFor();
    const events = await (await fetch(`${url}/api/v1/health/`)).json();
    assert.equal(events.status, "ok");
  });

  await step("«Mi cuenta»: verifica el correo con el código del buzón de desarrollo", async () => {
    await page.getByRole("button", { name: "Mi cuenta", exact: true }).click();
    await page.getByRole("heading", { name: "Mi cuenta", level: 1 }).waitFor();
    assert.equal(await page.getByTestId("email-status").innerText(), "Sin verificar");
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await page.getByRole("button", { name: "Enviar otro código" }).waitFor();
    const message = readMailboxFor(email, "Para confirmar que este correo es tuyo");
    const code = message.match(/\b[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}\b/)?.[0];
    assert.ok(code, "el correo trae el código");
    await page.getByLabel(/^Código de verificación/).fill("ZZZZZ-ZZZZZ");
    await page.getByRole("button", { name: "Verificar el correo" }).click();
    await page.getByText("El código no es válido o ha caducado").waitFor();
    await page.getByLabel(/^Código de verificación/).fill(code);
    await page.getByRole("button", { name: "Verificar el correo" }).click();
    await page.getByTestId("email-status").filter({ hasText: /^Verificado el/ }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Verificar el correo" }).count(), 0);
  });

  await step("«Mi cuenta»: cambia el nombre, la contraseña y cierra todas las sesiones", async () => {
    await page.getByRole("button", { name: "Mi cuenta", exact: true }).click();
    await page.getByRole("heading", { name: "Mi cuenta", level: 1 }).waitFor();
    assert.match(await page.getByTestId("account").innerText(), new RegExp(email));
    // Nombre visible: se guarda y se ve en el menú lateral
    const nameInput = page.getByRole("textbox", { name: /^Nombre visible/ });
    await nameInput.fill("Titular Renombrada");
    await page.getByRole("button", { name: "Guardar nombre" }).click();
    await page.getByTestId("current-user").filter({ hasText: "Titular Renombrada" }).waitFor();
    // Contraseña: la actual equivocada se rechaza con el error junto al campo
    const finalPassword = "clave-final-de-la-prueba-e2e";
    await page.getByRole("form", { name: "Cambiar la contraseña" }).getByLabel(/^Contraseña actual/).fill("no-es-la-actual");
    await page.getByLabel(/^Contraseña nueva/).fill(finalPassword);
    await page.getByLabel(/^Repite la contraseña nueva/).fill(finalPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await page.getByText("La contraseña actual no es correcta.").waitFor();
    await page.getByRole("form", { name: "Cambiar la contraseña" }).getByLabel(/^Contraseña actual/).fill(newPassword);
    await page.getByLabel(/^Contraseña nueva/).fill(finalPassword);
    await page.getByLabel(/^Repite la contraseña nueva/).fill(finalPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await page.getByRole("status").filter({ hasText: "Contraseña cambiada" }).waitFor();
    // Esta sesión sigue abierta
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
    // Cerrar todas las sesiones pide confirmación y vuelve al acceso
    await page.getByRole("button", { name: "Mi cuenta", exact: true }).click();
    await page.getByRole("button", { name: "Cerrar sesión en todos los equipos" }).click();
    await page.getByRole("button", { name: "Sí, cerrar todas" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    // Se vuelve a entrar con la contraseña nueva (la anterior ya no vale)
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(finalPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
  });

  await step("«Mi cuenta»: «Revisar una contraseña» con la lista local y Pwned Passwords por rango (respuesta de prueba)", async () => {
    await page.getByRole("button", { name: "Mi cuenta", exact: true }).click();
    const tool = page.getByRole("form", { name: "Revisar una contraseña" });
    await tool.waitFor();
    const input = tool.getByLabel(/^Contraseña que quieres revisar/);
    const results = tool.getByTestId("password-results");
    const local = tool.getByRole("button", { name: "Revisar en este equipo" });
    const online = tool.getByRole("button", { name: "Comprobar en filtraciones conocidas" });
    // Los dos botones de la pantalla tienen nombres accesibles distintos (el del cambio de contraseña lleva un prefijo oculto)
    assert.equal(await page.getByRole("button", { name: "Comprobar en filtraciones conocidas", exact: true }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Contraseña nueva: Comprobar en filtraciones conocidas", exact: true }).count(), 1);
    // Antes de pulsar se explica qué se consulta y qué sale del equipo
    assert.match(await page.getByRole("form", { name: "Cambiar la contraseña" }).innerText(), /solo 5 caracteres de una huella/);
    // Escribir no comprueba nada: sin pulsar no hay resultados ni peticiones
    await input.fill("Password123");
    await page.waitForTimeout(300);
    assert.equal(await results.count(), 0);
    assert.equal(existsSync(path.join(pwnedDir, "peticiones.jsonl")), false);
    // Lista local, sin conexión
    await local.click();
    await results.filter({ hasText: "Es una contraseña muy común" }).waitFor();
    assert.match(await results.innerText(), /Fuente: Lista local[^]*Comprobado el/);
    assert.equal(existsSync(path.join(pwnedDir, "peticiones.jsonl")), false, "la revisión local no sale del equipo");
    // Aparece en filtraciones: recuento y recomendación de cambiarla en el servicio original
    await input.fill(PW_LEAKED);
    assert.equal(await results.count(), 0, "al cambiar la contraseña se borra el resultado anterior");
    await online.click();
    await results.filter({ hasText: "Aparece en filtraciones conocidas (42 veces)" }).waitFor();
    const leaked = await results.innerText();
    assert.match(leaked, /cámbiala allí/);
    assert.match(leaked, /Fuente: Pwned Passwords \(Have I Been Pwned\)/);
    assert.match(leaked, /No está en la lista local/);
    // Sin coincidencias (el relleno con recuento 0 no cuenta), con su aclaración
    await input.fill(PW_CLEAN);
    await online.click();
    await results.filter({ hasText: "Sin coincidencias en la fuente consultada" }).waitFor();
    assert.match(await results.innerText(), /no garantiza que sea segura/);
    // Sin respuesta: «No se ha podido comprobar»
    await input.fill(PW_OFFLINE);
    await online.click();
    await results.filter({ hasText: "No se ha podido comprobar" }).waitFor();
    // Solo salieron los 5 primeros caracteres del hash, con relleno, y nunca la contraseña ni el hash completo
    const sent = readFileSync(path.join(pwnedDir, "peticiones.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(sent.map((r) => r.url), [PW_LEAKED, PW_CLEAN, PW_OFFLINE].map((p) => `https://api.pwnedpasswords.com/range/${sha1(p).slice(0, 5)}`));
    for (const r of sent) assert.equal(r.headers["Add-Padding"], "true");
    const raw = readFileSync(path.join(pwnedDir, "peticiones.jsonl"), "utf8");
    for (const p of [PW_LEAKED, PW_CLEAN, PW_OFFLINE]) {
      assert.ok(!raw.includes(p) && !raw.includes(sha1(p).slice(5)), "no se envía la contraseña ni el resto del hash");
    }
    await page.screenshot({ path: path.join(shots, "mi-cuenta-revisar-contrasena.png"), fullPage: true });
    // También como botón opcional al cambiar la contraseña (no comprueba nada hasta pulsarlo)
    const change = page.getByRole("form", { name: "Cambiar la contraseña" });
    await change.getByLabel(/^Contraseña nueva/).fill(PW_LEAKED);
    assert.equal(await change.getByTestId("password-results").count(), 0);
    await change.getByRole("button", { name: "Comprobar en filtraciones conocidas" }).click();
    await change.getByTestId("password-results").filter({ hasText: "(42 veces)" }).waitFor();
    await change.getByLabel(/^Contraseña nueva/).fill("");
    await input.fill("");
  });

  await step("«Avisos de seguridad» muestra los avisos de INCIBE con su fuente y la relevancia posible", async () => {
    // Canal inventado con la estructura del RSS de INCIBE: la prueba no se conecta a internet.
    manage(["sync_incibe", "--from-file", `ciudadania=${path.join(here, "fixtures", "incibe-prueba.xml")}`], testDb);
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("button", { name: "Añadir elemento" }).click();
    await page.locator("form.form--panel").getByLabel(/^Nombre/).fill("Correo de Prueba");
    await page.locator("form.form--panel").getByRole("button", { name: "Añadir", exact: true }).click();
    await page.getByTestId("inventory-item").filter({ hasText: "Correo de Prueba" }).waitFor();

    await page.getByRole("button", { name: "Avisos de seguridad" }).click();
    await page.getByRole("heading", { name: "Avisos de seguridad", level: 1 }).waitFor();
    const alerts = page.getByTestId("security-alert");
    await alerts.first().waitFor();
    assert.equal(await alerts.count(), 2);
    const hit = alerts.filter({ hasText: "suplantan a Correo de Prueba" });
    assert.match(await hit.innerText(), /Relevancia posible: «Correo de Prueba»/);
    assert.match(await hit.innerText(), /INCIBE · Avisos para la ciudadanía/);
    assert.doesNotMatch(await alerts.filter({ hasText: "sin relación" }).innerText(), /Relevancia posible/);
    // El canal técnico nunca se ha leído: se dice, no se presenta como al día
    assert.match(await page.getByTestId("alert-source").filter({ hasText: "INCIBE-CERT" }).innerText(), /Aún no se ha leído/);
    // El enlace va al navegador del sistema (en la prueba solo se anota), nunca dentro de la app
    await hit.getByRole("link", { name: /Leer el aviso completo/ }).click();
    await page.waitForFunction(() => true);
    await page.waitForTimeout(300);
    const opened = await app.evaluate(() => globalThis.__enlacesExternos ?? []);
    assert.ok(opened.includes("https://www.incibe.es/ciudadania/avisos/aviso-de-prueba-1"), JSON.stringify(opened));
    assert.equal(page.url(), "app://legado/index.html");
  });

  await step("«Necesito orientación» pregunta una cosa cada vez, enlaza la fuente oficial y guarda la lista", async () => {
    await page.getByRole("button", { name: "Necesito orientación" }).click();
    await page.getByRole("heading", { name: "Necesito orientación", level: 1 }).waitFor();
    const stepBox = page.getByTestId("guidance-step");
    await stepBox.getByRole("heading", { name: "¿En qué te podemos orientar?" }).waitFor();
    assert.match(await page.locator("main").innerText(), /no asesoramiento jurídico/);
    await stepBox.getByRole("button", { name: "Sus cuentas y servicios digitales" }).click();
    await stepBox.getByRole("heading", { name: "¿De qué servicio se trata?" }).waitFor();
    await stepBox.getByRole("button", { name: /^Google/ }).click();
    const topic = page.getByTestId("guidance-topic");
    await topic.getByRole("heading", { name: "La cuenta de Google de una persona fallecida" }).waitFor();
    assert.match(await topic.innerText(), /Siguiente paso:[\s\S]*Fuente: Ayuda de Cuenta de Google/);
    // El enlace oficial se abre fuera de la app (en la prueba solo se anota)
    await topic.getByRole("link", { name: /solicitud sobre la cuenta de un usuario fallecido/ }).click();
    await page.waitForTimeout(300);
    assert.ok((await app.evaluate(() => globalThis.__enlacesExternos ?? [])).includes("https://support.google.com/accounts/troubleshooter/6357590?hl=es"));
    // A la lista, y se marca «Hecho»
    await topic.getByRole("button", { name: /^Añadir a mi lista: La cuenta de Google/ }).click();
    const task = page.getByTestId("guidance-task").filter({ hasText: "La cuenta de Google" });
    await task.waitFor();
    await task.getByRole("combobox").selectOption("hecho");
    await page.getByRole("status").filter({ hasText: "Hecho" }).waitFor();
    // Volver atrás y al plan de primeros pasos
    await page.getByRole("button", { name: "Empezar de nuevo" }).click();
    await stepBox.getByRole("button", { name: "Acaba de fallecer alguien: por dónde empezar" }).click();
    assert.equal(await page.getByTestId("guidance-topic").count(), 6);
    // La lista se guarda en el servidor: sigue ahí al volver
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("button", { name: "Necesito orientación" }).click();
    const saved = page.getByTestId("guidance-task").filter({ hasText: "La cuenta de Google" });
    await saved.waitFor();
    assert.equal(await saved.getByRole("combobox").inputValue(), "hecho");
  });

  await step("«Ayuda» explica los apartados y lo que está simulado", async () => {
    await page.getByRole("button", { name: "Ayuda", exact: true }).click();
    await page.getByRole("heading", { name: "Ayuda", level: 1 }).waitFor();
    const text = await page.locator("main").innerText();
    for (const s of ["Mi legado", "Personas de confianza", "Documentos", "Actividad", "Qué está simulado", "no es cifrado de extremo a extremo"]) {
      assert.ok(text.toLowerCase().includes(s.toLowerCase()), `falta «${s}» en la ayuda`);
    }
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
  });

  await step("si el backend se detiene, la app lo detecta y lo explica sin perder la pantalla", async () => {
    await stopBackend(backend);
    await page.getByRole("button", { name: "Comprobar ahora" }).click();
    await waitKind(page, "unreachable");
    await page.getByRole("alert").filter({ hasText: "Sin conexión con el servidor" }).waitFor();
    await page.screenshot({ path: path.join(shots, "5-sin-conexion-con-sesion.png") });
  });

  await step("no navega fuera de la app ni abre ventanas", async () => {
    // Con LEGADO_E2E_BACKGROUND la app no abre el navegador del sistema: anota el enlace que habría abierto
    // fuera de la app (nunca dentro de su ventana).
    assert.equal(await page.evaluate(() => window.open("https://example.com") === null), true);
    await page.waitForTimeout(200);
    assert.ok((await app.evaluate(() => globalThis.__enlacesExternos)).includes("https://example.com/"));
    await page.evaluate(() => {
      location.href = "https://example.com/";
    });
    await page.waitForTimeout(500);
    assert.equal(page.url(), "app://legado/index.html");
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  });
} finally {
  await app.close();
  if (backend) await stopBackend(backend);
}

await step("rechaza una dirección http remota sin consultarla", async () => {
  const second = await launch("http://servidor-remoto.test:8000");
  try {
    await waitKind(second.page, "invalid_config");
    assert.match(await second.page.locator('[data-testid="backend-status"]').innerText(), /https:\/\//);
    await second.page.screenshot({ path: path.join(shots, "6-direccion-no-valida.png") });
  } finally {
    await second.app.close();
  }
});

rmSync(userData, { recursive: true, force: true });
rmSync(pwnedDir, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas. Capturas en ${shots}`);
process.exit(failed ? 1 : 0);
