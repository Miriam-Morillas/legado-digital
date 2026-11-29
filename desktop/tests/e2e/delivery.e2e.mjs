// M12-M14 y T07-T09 en la ventana real: comprobaciones sin respuesta → avisos → revisión por la revisora en la app →
// entrega de prueba → el destinatario abre su paquete con el código y descarga el documento.
// Uso: pnpm run test:e2e:entrega  (crea de cero la base de datos «legado_e2e»; no toca la de la demo)
// La ventana se abre fuera de la vista y sin quitar el foco (E2E_SHOW=1 la muestra).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, manage, startBackend, stopBackend, totp } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, "../..");
const shots = process.env.E2E_SCREENSHOTS ?? path.join(here, "output");
mkdirSync(shots, { recursive: true });
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-entrega-"));
const mailbox = path.resolve(desktopDir, "../backend/var/correo-desarrollo");
const PASSWORD = "clave-de-la-demo-e2e-larga";
const DOC = `Fotos de la familia ${Date.now()} «para Luis»`;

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

function lastMail(to, marker) {
  const files = existsSync(mailbox) ? readdirSync(mailbox).map((f) => path.join(mailbox, f)) : [];
  const found = files
    .map((f) => ({ f, text: readFileSync(f, "utf8") }))
    .filter(({ text }) => text.includes(`To: ${to}`) && text.includes(marker))
    .sort((a, b) => statSync(a.f).mtimeMs - statSync(b.f).mtimeMs)
    .pop();
  assert.ok(found, `no hay mensaje para ${to}`);
  return found.text.split(marker)[1].trim().split(/\s+/)[0];
}

// ---- Preparación: base de datos aparte, reloj de demo activo y cuentas ficticias de la demo
const env = { ...freshTestDatabase(), DEMO_MODE: "true", DEMO_PASSWORD: PASSWORD };
manage(["seed_demo"], env);
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
let backend = await startBackend(port, env);

// Un token por cuenta: iniciar sesión en cada llamada chocaría con el límite de 5 intentos por minuto y correo.
const tokens = new Map();
async function tokenFor(email) {
  if (!tokens.has(email)) {
    const r = await fetch(`${url}/api/v1/auth/login/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(r.status, 200, `acceso de ${email}`);
    // La sesión llega en la cookie (manual de login): se guarda su valor para las llamadas directas de la prueba
    const cookie = (r.headers.getSetCookie?.() ?? []).find((c) => /^(__Host-)?session=/.test(c)) ?? "";
    tokens.set(email, cookie.split(";")[0].split("=")[1]);
  }
  return tokens.get(email);
}

async function api(email, method, p, body) {
  const token = await tokenFor(email);
  const init = { method, headers: { Cookie: `session=${token}` } };
  if (body instanceof FormData) init.body = body;
  else if (body) {
    init.body = JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  const r = await fetch(url + p, init);
  return r.status === 204 ? null : r.json();
}

const ANA = "ana@demo.legado.test";
const LUIS = "luis@demo.legado.test";
const REVISORA = "revisora@demo.legado.test";

// Ana añade un documento a su paquete «Para Luis» (el de la demo ya incluye el álbum)
const form = new FormData();
form.append("file", new Blob([DOC]), "fotos.txt");
form.append("title", "Fotos de la familia");
const doc = await api(ANA, "POST", "/api/v1/documents/", form);
const pkgs = await api(ANA, "GET", "/api/v1/packages/");
const forLuis = pkgs.find((p) => p.title === "Para Luis");
const NOTE = `Router de casa: clave-ficticia-${Date.now()}`;
await api(ANA, "PATCH", `/api/v1/packages/${forLuis.id}/`, { documents: [doc.id], secret_label: "Acceso al router", secret_note: NOTE });
await api(ANA, "GET", "/api/v1/continuity/"); // empieza a contar el plazo

const launch = async () => {
  const app = await electron.launch({
    executablePath: require("electron"),
    args: [desktopDir],
    env: { ...process.env, LEGADO_BACKEND_URL: url, LEGADO_USER_DATA_DIR: userData, LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1" },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  return { app, page };
};
const { app, page } = await launch();

async function login(email) {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 15_000 });
  await page.getByLabel(/^Correo electrónico/).fill(email);
  await page.getByLabel(/^Contraseña/).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
}
async function logout() {
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
}
function tick(days) {
  manage(["demo_clock", "--advance-days", String(days)], env);
  return manage(["run_scheduler"], env);
}

try {
  await step("D01-D03: Ana ensaya lo que recibiría Luis, revisa la preparación y descarga su guía", async () => {
    const before = await api(LUIS, "GET", "/api/v1/received/");
    await login(ANA);
    await page.getByRole("button", { name: "Personas de confianza", exact: true }).click();
    await page.getByRole("button", { name: "Ver lo que recibiría Luis" }).click();
    const reh = page.getByTestId("rehearsal");
    await reh.waitFor();
    assert.match(await reh.innerText(), /no tiene acceso a nada de esto[\s\S]*Para Luis[\s\S]*Acceso al router[\s\S]*Fotos de la familia/);
    assert.doesNotMatch(await reh.innerText(), /Para Marta|Plataforma de vídeo|clave-ficticia/);
    await page.screenshot({ path: path.join(shots, "entrega-0-ensayo.png") });
    await page.getByRole("button", { name: "Mi legado", exact: true }).click();
    await page.getByRole("navigation", { name: "Partes de Mi legado" }).getByRole("button", { name: "Preparación" }).click();
    const issues = page.getByTestId("readiness-issue");
    await issues.first().waitFor();
    assert.match(await page.locator("main").innerText(), /Red social de fotos[\s\S]*no tiene instrucciones[\s\S]*Marta, destinataria|Marta[\s\S]*no ha aceptado/);
    const guidePath = path.join(userData, "guia.html");
    await app.evaluate(({ dialog: d }, out) => {
      d.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, guidePath);
    await page.getByRole("button", { name: "Descargar guía portable (HTML)" }).click();
    await page.getByRole("status").filter({ hasText: "Guía guardada" }).waitFor();
    const guide = readFileSync(guidePath, "utf8");
    assert.ok(guide.includes("Plan de continuidad digital de Ana Ruiz") && guide.includes("Tareas pendientes"));
    assert.ok(!/<script/i.test(guide) && !/(src|href)=["']?(https?:|\/\/)/.test(guide), "guía autocontenida");
    assert.ok(!guide.includes(NOTE), "la nota de un solo uso no va en la guía");
    await page.screenshot({ path: path.join(shots, "entrega-0-preparacion.png") });
    await logout();
    assert.deepEqual(await api(LUIS, "GET", "/api/v1/received/"), before); // el ensayo no da acceso
  });

  await step("la inactividad solo genera avisos y una revisión; nada se entrega", async () => {
    assert.match(tick(31), /casos abiertos 1, avisos 0/);
    assert.match(manage(["run_scheduler"], env), /casos abiertos 0, avisos 0/); // repetirlo no duplica
    assert.match(tick(8), /avisos 1/);
    assert.match(tick(8), /avisos 1/);
    assert.match(tick(8), /a revisión 1/);
    tick(60);
    tick(60);
    assert.deepEqual(await api(LUIS, "GET", "/api/v1/received/"), []);
    const plan = await api(ANA, "GET", "/api/v1/continuity/");
    assert.equal(plan.open_case.state, "revision_pendiente");
    assert.deepEqual(plan.open_case.notices.map((n) => n.kind + n.seq), ["recordatorio1", "aviso1", "aviso2"]);
  });

  await step("Ana ve el proceso en «Actividad» con sus avisos", async () => {
    await login(ANA);
    await page.getByRole("button", { name: "Actividad", exact: true }).click();
    const open = page.getByTestId("open-case");
    await open.waitFor();
    assert.match(await open.innerText(), /Revisión pendiente[\s\S]*recordatorio[\s\S]*aviso 2/);
    await page.screenshot({ path: path.join(shots, "entrega-1-actividad.png") });
    await logout();
  });

  await step("la revisora toma el caso y lo aprueba con evidencia ficticia", async () => {
    await login(REVISORA);
    await page.getByRole("heading", { name: "Casos de revisión" }).waitFor();
    const c = page.getByTestId("review-case");
    assert.match(await c.innerText(), /Ana Ruiz[\s\S]*Revisión pendiente[\s\S]*3 avisos enviados/);
    assert.doesNotMatch(await page.locator("main").innerText(), /Para Luis|Fotos de la familia|Luis Ruiz/);
    await page.getByRole("button", { name: "Tomar el caso" }).click();
    await page.getByRole("button", { name: "Aprobar (simulación)" }).click();
    await page.getByLabel(/^Evidencia ficticia/).fill("corta");
    await page.getByRole("button", { name: "Registrar y aprobar" }).click();
    await page.getByText("al menos 10 caracteres").waitFor();
    await page.getByLabel(/^Evidencia ficticia/).fill("Certificado ficticio n.º 4521 revisado (simulación).");
    await page.getByRole("button", { name: "Registrar y aprobar" }).click();
    await page.getByRole("status").filter({ hasText: "aprobado (simulación)" }).waitFor();
    await c.filter({ hasText: "Aprobación de prueba" }).waitFor();
    await page.screenshot({ path: path.join(shots, "entrega-2-revision.png") });
    await logout();
  });

  await step("tras la espera de la demo se entrega; Luis abre su paquete con el código", async () => {
    tick(1);
    assert.deepEqual(await api(LUIS, "GET", "/api/v1/received/"), []);
    assert.match(tick(2), /entregas 1/);
    await login(LUIS);
    await page.getByRole("button", { name: "Paquetes recibidos", exact: true }).click();
    const item = page.getByTestId("received");
    await item.filter({ hasText: "Para Luis" }).waitFor();
    assert.match(await item.innerText(), /De Ana Ruiz[\s\S]*Cerrado/);
    await page.getByLabel(/^Código de entrega/).fill("AAAA-BBBB-CCCC");
    await page.getByRole("button", { name: "Abrir el paquete" }).click();
    await page.getByText(/no es válido/).waitFor();
    await page.getByLabel(/^Código de entrega/).fill(lastMail(LUIS, "Código de entrega:"));
    await page.getByRole("button", { name: "Abrir el paquete" }).click();
    const detail = page.getByTestId("received-detail");
    await detail.waitFor();
    assert.match(await detail.innerText(), /Luis, aquí tienes las fotos[\s\S]*Fotos de la familia[\s\S]*Álbum familiar en la nube/);
    assert.doesNotMatch(await detail.innerText(), /Diario personal|Plataforma de vídeo/);
    const saved = path.join(userData, "recibido.txt");
    await app.evaluate(({ dialog }, out) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, saved);
    await page.getByRole("button", { name: "Descargar Fotos de la familia" }).click();
    await page.getByRole("status").filter({ hasText: "guardado en tu equipo" }).waitFor();
    assert.equal(readFileSync(saved, "utf8"), DOC);
    await page.screenshot({ path: path.join(shots, "entrega-3-recibido.png") });
  });

  await step("la nota de un solo uso avisa antes de abrirse, se ve una vez, se guarda como .txt y desaparece", async () => {
    const card = page.getByTestId("one-time-secret");
    assert.match(await card.innerText(), /Acceso al router[\s\S]*una sola vez/);
    assert.doesNotMatch(await page.locator("main").innerText(), new RegExp(NOTE));
    await card.getByRole("button", { name: "Abrir la nota" }).click();
    const dialog = page.getByRole("dialog", { name: "Antes de abrir la nota" });
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /solo se puede ver una vez[\s\S]*se borrará del servidor/);
    await page.screenshot({ path: path.join(shots, "entrega-4-aviso-nota.png") });
    await dialog.getByRole("button", { name: "Cancelar" }).click(); // cancelar no la gasta
    await card.getByRole("button", { name: "Abrir la nota" }).click();
    await page.getByRole("button", { name: "Abrir ahora" }).click();
    assert.equal(await page.getByTestId("secret-text").innerText(), NOTE);
    const txt = path.join(userData, "nota.txt");
    await app.evaluate(({ dialog: d }, out) => {
      d.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, txt);
    await page.getByRole("button", { name: "Guardar como .txt" }).click();
    await page.getByRole("status").filter({ hasText: "Nota guardada como .txt" }).waitFor();
    assert.equal(readFileSync(txt, "utf8"), NOTE);
    await page.screenshot({ path: path.join(shots, "entrega-5-nota.png") });
    await page.getByRole("button", { name: "He terminado, cerrar" }).click();
    await card.getByText("Ya la abriste una vez").waitFor();
    assert.equal(await card.getByRole("button", { name: "Abrir la nota" }).count(), 0);
    const again = await fetch(`${url}/api/v1/received/${(await api(LUIS, "GET", "/api/v1/received/"))[0].id}/secret/reveal/`, {
      method: "POST",
      headers: { Cookie: `session=${await tokenFor(LUIS)}` },
    });
    assert.equal(again.status, 410);
    await logout();
  });

  await step("D03: Luis descarga la guía de su paquete, solo con lo suyo", async () => {
    await login(LUIS);
    await page.getByRole("button", { name: "Paquetes recibidos", exact: true }).click();
    await page.getByRole("button", { name: "Ver Para Luis" }).click();
    const gp = path.join(userData, "guia-luis.html");
    await app.evaluate(({ dialog: d }, out) => {
      d.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, gp);
    await page.getByRole("button", { name: "Descargar guía (HTML)" }).click();
    await page.getByRole("status").filter({ hasText: "Guía guardada" }).waitFor();
    const g = readFileSync(gp, "utf8");
    assert.ok(g.includes("Luis, aquí tienes las fotos") && g.includes("Fotos de la familia"));
    assert.ok(!g.includes("Para Marta") && !g.includes("Diario personal") && !g.includes(NOTE) && !/<script/i.test(g));
    await logout();
  });

  await step("tras reiniciar el servidor, los datos, la entrega y el cifrado siguen ahí (persistencia)", async () => {
    await stopBackend(backend);
    backend = await startBackend(port, env); // el llavero no se regenera (create_keys es idempotente)
    const received = await api(LUIS, "GET", "/api/v1/received/");
    assert.equal(received[0].title, "Para Luis");
    assert.equal(received[0].unlocked, true);
    const r = await fetch(`${url}/api/v1/received/${received[0].id}/documents/${doc.id}/download/`, {
      headers: { Cookie: `session=${await tokenFor(LUIS)}` },
    });
    assert.equal(r.status, 200);
    assert.equal(Buffer.from(await r.arrayBuffer()).toString("utf8"), DOC);
    const inv = await api(ANA, "GET", "/api/v1/inventory/");
    assert.ok(inv.some((i) => i.name === "Diario personal"));
  });

  await step("Marta (sin invitación aceptada) no recibe nada", async () => {
    assert.deepEqual(await api("marta@demo.legado.test", "GET", "/api/v1/received/"), []);
  });

  await step("Ana ve en su historial la entrega y que Luis la abrió", async () => {
    await login(ANA);
    await page.getByRole("button", { name: "Actividad", exact: true }).click();
    const hist = page.getByRole("list", { name: "Historial" });
    await hist.getByText("Entrega de prueba hecha tras una aprobación (simulación)").waitFor();
    await hist.getByText("Un destinatario ha abierto su paquete").first().waitFor();
    assert.equal(await page.getByTestId("open-case").count(), 0);
  });
  await step("la aseguradora solo ve referencias y estado; Ana activa su servicio con el código de su póliza", async () => {
    await logout();
    await login("aseguradora@demo.legado.test");
    await page.getByRole("heading", { name: "Servicios de Aseguradora Ficticia S.A." }).waitFor();
    await page.getByTestId("policy").filter({ hasText: "POL-DEMO-0001" }).filter({ hasText: "Activo" }).waitFor();
    await page.getByLabel(/^Referencia de la póliza/).fill("POL-E2E-0001");
    await page.getByRole("button", { name: "Crear código de activación" }).click();
    const codeText = await page.getByTestId("activation-code").locator("code").innerText();
    assert.match(codeText, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    await logout();
    await login(ANA);
    await page.getByRole("button", { name: "Servicio y exportación" }).click();
    const service = page.getByTestId("service");
    assert.match(await service.innerText(), /Particular[\s\S]*Periodo de prueba/);
    await page.getByLabel(/^Código de activación/).fill(codeText);
    await page.getByRole("button", { name: "Activar con mi póliza" }).click();
    await page.getByRole("status").filter({ hasText: "Servicio activado con tu póliza de Aseguradora Ficticia S.A." }).waitFor();
    assert.match(await service.innerText(), /Incluido en una póliza[\s\S]*Activo[\s\S]*POL-E2E-0001/);
    // Exportación: ZIP con sus datos y documentos, sin datos de otras cuentas ni la nota de un solo uso
    const zipPath = path.join(userData, "export.zip");
    await app.evaluate(({ dialog: d }, out) => {
      d.showSaveDialog = async () => ({ canceled: false, filePath: out });
    }, zipPath);
    await page.getByRole("button", { name: "Exportar mis datos (ZIP)" }).click();
    await page.getByRole("status").filter({ hasText: "Exportación guardada" }).waitFor();
    const zip = readFileSync(zipPath);
    assert.equal(zip.subarray(0, 2).toString(), "PK");
    const zipText = zip.toString("latin1");
    assert.ok(zipText.includes("datos.json") && zipText.includes("LEEME.txt") && zipText.includes("documentos/"));
    assert.ok(!zip.includes(Buffer.from(NOTE)), "la nota de un solo uso no se exporta");
    await page.screenshot({ path: path.join(shots, "entrega-6-servicio.png") });
    await logout();
    await login("aseguradora@demo.legado.test");
    await page.getByTestId("policy").filter({ hasText: "POL-E2E-0001" }).filter({ hasText: "Activo" }).waitFor();
    const text = await page.locator("main").innerText();
    assert.doesNotMatch(text, /Ana Ruiz|ana@demo|Para Luis|Fotos de la familia|Diario/);
    await page.screenshot({ path: path.join(shots, "entrega-7-aseguradora.png") });
    // Solicitudes directas: nada del legado de Ana
    for (const p of ["/api/v1/inventory/", "/api/v1/documents/", "/api/v1/packages/", "/api/v1/review/cases/", "/api/v1/received/"]) {
      const r = await fetch(url + p, { headers: { Cookie: `session=${await tokenFor("aseguradora@demo.legado.test")}` } });
      assert.equal(r.status, 403, p);
    }
  });

  await step("recuperación asistida: la revisora solo puede aprobarla pasada la espera; después basta la contraseña", async () => {
    const MARTA = "marta@demo.legado.test";
    const post = async (p, body, auth = true) => {
      const headers = { "Content-Type": "application/json" };
      if (auth) headers.Cookie = `session=${await tokenFor(MARTA)}`;
      const r = await fetch(url + p, { method: "POST", headers, body: JSON.stringify(body) });
      return { status: r.status, body: r.status === 204 ? null : await r.json() };
    };
    const setup = await post("/api/v1/auth/mfa/setup/", { current_password: PASSWORD });
    assert.equal(setup.status, 200);
    assert.equal((await post("/api/v1/auth/mfa/confirm/", { code: totp(setup.body.secret) })).status, 200);
    // Marta pide la recuperación desde la app: tras la contraseña, «He perdido el móvil y los códigos de respaldo»
    await logout();
    await login(MARTA);
    await page.getByRole("heading", { name: "Verificación en dos pasos" }).waitFor();
    await page.getByRole("button", { name: "He perdido el móvil y los códigos de respaldo" }).click();
    assert.match(await page.getByTestId("mfa-lost").innerText(), /espera de seguridad[\s\S]*revisora/);
    await page.getByRole("button", { name: "Pedir la recuperación asistida" }).click();
    const done = page.getByTestId("mfa-recovery-requested");
    await done.waitFor();
    assert.match(await done.innerText(), /Solicitud registrada[\s\S]*a partir del/);
    await page.getByRole("button", { name: "Entendido" }).click();

    await login(REVISORA);
    const section = page.getByTestId("mfa-recoveries");
    const item = section.getByTestId("mfa-recovery").filter({ hasText: "Marta" });
    await item.waitFor();
    assert.match(await item.innerText(), /Se podrá decidir a partir del/);
    assert.equal(await item.getByRole("button", { name: /^Aprobar \(simulación\)/ }).isDisabled(), true, "antes de la espera no se aprueba");
    await logout();

    tick(8); // pasa la espera de 7 días (reloj de la demo)
    await login(REVISORA);
    await item.filter({ hasText: "Ya se puede decidir" }).waitFor();
    await item.getByRole("button", { name: /^Aprobar \(simulación\)/ }).click();
    await item.getByLabel("Evidencia ficticia de la comprobación").fill("corta");
    await item.getByRole("button", { name: "Registrar y aprobar" }).click();
    await item.getByText("al menos 10 caracteres").waitFor();
    await item.getByLabel("Evidencia ficticia de la comprobación").fill("Identidad comprobada por videollamada (simulación).");
    await item.getByRole("button", { name: "Registrar y aprobar" }).click();
    await page.getByRole("status").filter({ hasText: "aprobada (simulación)" }).waitFor();
    await page.screenshot({ path: path.join(shots, "entrega-8-recuperacion.png") });
    assert.equal(await section.getByTestId("mfa-recovery").count(), 0);
    // Marta vuelve a entrar con la contraseña sola (sus sesiones anteriores se cerraron)
    const again = await post("/api/v1/auth/login/", { email: MARTA, password: PASSWORD }, false);
    assert.ok(again.body.user, "entra con la contraseña sola");
    assert.equal(again.body.mfa_required, undefined);
  });
} finally {
  await app.close();
  await stopBackend(backend);
}

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas. Capturas en ${shots}`);
process.exit(failed ? 1 : 0);
