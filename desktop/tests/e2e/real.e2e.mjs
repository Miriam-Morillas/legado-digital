// Versión real (LEGADO_MODE=real): sin rótulos de demo, registro con código de recuperación, bienvenida,
// invitación con el código en pantalla y recuperación de la cuenta sin correo.
// Uso: pnpm run test:e2e:real  (base de datos propia «legado_e2e_real»; ventana fuera de la vista)
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { freePort, freshTestDatabase, startBackend, stopBackend, totp } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");
const axeSource = require("axe-core").source;
const axeProblems = [];
/** Auditoría axe-core (WCAG 2.2 A/AA) de la pantalla actual; los incumplimientos se acumulan y se comprueban al final. */
async function axe(screen) {
  const v = await page.evaluate(async (src) => {
    if (!window.axe) (0, eval)(src);
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } });
    return r.violations.map((x) => `${x.id} (${x.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  }, axeSource);
  v.forEach((x) => axeProblems.push(`${screen}: ${x}`));
}
const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const userData = mkdtempSync(path.join(tmpdir(), "legado-e2e-real-"));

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

// Este recorrido entra muchas veces con la misma cuenta en pocos minutos: el límite por correo (5/min) se sube solo
// para este servidor de pruebas. El límite en sí lo comprueban las pruebas del backend (accounts/tests).
const env = { ...freshTestDatabase("legado_e2e_real"), LEGADO_MODE: "real", THROTTLE_LOGIN_EMAIL: "30/min", THROTTLE_MFA_USER: "30/min" };
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const backend = await startBackend(port, env);
const email = `real-${Date.now()}@e2e.legado.test`;
const password = "clave-de-la-version-real-larga";
const newPassword = "otra-clave-de-la-version-real";
let recoveryCode = "";

const app = await electron.launch({
  executablePath: require("electron"),
  args: [desktopDir],
  env: { ...process.env, LEGADO_BACKEND_URL: url, LEGADO_USER_DATA_DIR: userData, LEGADO_E2E_BACKGROUND: process.env.E2E_SHOW === "1" ? "0" : "1" },
});
const page = await app.firstWindow();
await page.waitForLoadState("domcontentloaded");
page.setDefaultTimeout(10_000);

try {
  await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor({ timeout: 20_000 });

  await step("sin rótulos de demo ni cuentas de prueba", async () => {
    await page.getByText("Conectado").first().waitFor();
    assert.equal(await page.getByText("Demo · datos ficticios").count(), 0);
    assert.equal(await page.getByText("¿Cuentas de prueba?").count(), 0);
    assert.doesNotMatch(await page.locator("footer").innerText(), /demostración|ficticios/);
    // Pie sin la frase de simulaciones (decisión de la persona responsable, 29-11-2026): lo simulado se rotula donde
    // ocurre («Servicio»: pagos simulados; revisión: «Simulación»).
    assert.match(await page.locator("footer").innerText(), /No sustituye un testamento/);
  });

  await step("registro: código de recuperación una sola vez y bienvenida", async () => {
    await page.getByRole("button", { name: "Es mi primera vez" }).click();
    assert.doesNotMatch(await page.locator("main").innerText(), /datos ficticios/);
    await page.getByLabel(/^Nombre visible/).fill("Persona Real");
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(password);
    await page.getByLabel(/^Repite la contraseña/).fill(password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await page.getByRole("heading", { name: "Guarda tu código de recuperación" }).waitFor();
    recoveryCode = (await page.getByTestId("recovery-code").locator("code").innerText()).trim();
    await axe("código de recuperación");
    await page.getByLabel("Lo he guardado en un lugar seguro").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByTestId("welcome").waitFor();
    await axe("bienvenida");
    assert.match(await page.getByTestId("guide").innerText(), /[01] de 6 pasos completados/);
  });

  await step("invitar muestra el código para pasarlo, sin correo", async () => {
    await page.getByRole("button", { name: "Personas de confianza", exact: true }).click();
    await page.getByRole("button", { name: "Añadir persona" }).click();
    const form = page.locator("form.form--panel");
    await form.getByLabel(/^Nombre/).fill("Luis Real");
    await form.getByLabel(/^Correo/).fill("luis-real@e2e.legado.test");
    await form.getByRole("button", { name: /^(Añadir|Guardar)/ }).click();
    await page.getByTestId("person").filter({ hasText: "Luis Real" }).waitFor();
    await page.getByRole("button", { name: /Enviar invitación|Invitar/ }).first().click();
    const panel = page.getByTestId("invitation-code");
    await panel.waitFor();
    assert.match(await panel.locator("code").innerText(), /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.match(await panel.innerText(), /luis-real@e2e\.legado\.test/);
    await axe("código de invitación");
    assert.doesNotMatch(await page.locator("main").innerText(), /buzón de desarrollo/);
  });

  await step("«He olvidado mi contraseña» usa el código de recuperación y da uno nuevo", async () => {
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.getByRole("button", { name: "He olvidado mi contraseña" }).click();
    await page.getByRole("heading", { name: "Recuperar tu cuenta" }).waitFor();
    await axe("recuperar la cuenta");
    assert.doesNotMatch(await page.locator("main").innerText(), /buzón/);
    await page.getByLabel(/^Correo de tu cuenta/).fill(email);
    await page.getByLabel(/^Código de recuperación/).fill("MAL00-MAL00-MAL00-MAL00");
    await page.getByLabel(/^Contraseña nueva/).fill(newPassword);
    await page.getByLabel(/^Repite la contraseña nueva/).fill(newPassword);
    await page.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await page.getByRole("alert").filter({ hasText: "no son correctos" }).waitFor();
    await page.getByLabel(/^Código de recuperación/).fill(recoveryCode.toLowerCase());
    await page.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await page.getByRole("heading", { name: "Guarda tu código de recuperación" }).waitFor();
    const fresh = (await page.getByTestId("recovery-code").locator("code").innerText()).trim();
    assert.notEqual(fresh, recoveryCode);
    await page.getByLabel("Lo he guardado en un lugar seguro").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("status").filter({ hasText: "Contraseña cambiada" }).waitFor();
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(newPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
  });

  await step("«Mi cuenta» genera un código de recuperación nuevo con la contraseña actual", async () => {
    await page.getByRole("button", { name: "Mi cuenta", exact: true }).click();
    await page.getByRole("button", { name: "Generar un código nuevo" }).click();
    await page.getByText("Escribe tu contraseña actual.").waitFor();
    await page.getByRole("form", { name: "Código de recuperación" }).getByLabel(/^Contraseña actual/).fill(newPassword);
    await page.getByRole("button", { name: "Generar un código nuevo" }).click();
    await page.getByTestId("new-recovery-code").waitFor();
    await axe("mi cuenta con código nuevo");
  });

let mfaSecret = "";
  await step("verificación en dos pasos: se activa con QR y código, y sin el código no se entra", async () => {
    const mfa = page.getByTestId("mfa");
    await mfa.getByRole("button", { name: "Activar la verificación en dos pasos" }).click();
    await mfa.getByLabel(/^Contraseña actual/).fill("no-es-la-contraseña");
    await mfa.getByRole("button", { name: "Continuar" }).click();
    await mfa.getByText("La contraseña no es correcta.").waitFor();
    await mfa.getByLabel(/^Contraseña actual/).fill(newPassword);
    await mfa.getByRole("button", { name: "Continuar" }).click();
    const secret = (await mfa.getByTestId("mfa-secret").innerText()).replace(/\s/g, "");
    assert.match(secret, /^[A-Z2-7]{32}$/);
    mfaSecret = secret;
    assert.equal(await mfa.getByRole("img", { name: /Código QR/ }).count(), 1);
    await axe("activar la verificación en dos pasos");
    await mfa.getByLabel(/^Código de la app/).fill(totp(secret));
    await mfa.getByRole("button", { name: "Activar" }).click();
    const codesBox = mfa.getByTestId("mfa-backup-codes");
    await codesBox.waitFor();
    const backup = (await codesBox.locator("code").allInnerTexts()).map((c) => c.trim());
    assert.equal(backup.length, 10);
    await axe("códigos de respaldo");
    await mfa.getByLabel("Los he guardado en un lugar seguro").check();
    await mfa.getByRole("button", { name: "Terminar" }).click();
    await mfa.getByTestId("mfa-state").filter({ hasText: "Activada" }).waitFor();

    // Al volver a entrar, la contraseña sola no basta
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(newPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Verificación en dos pasos" }).waitFor();
    await axe("segundo paso del acceso");
    const valid = new Set([totp(secret, -1), totp(secret), totp(secret, 1)]);
    let wrong = "000000";
    while (valid.has(wrong)) wrong = String(Number(wrong) + 1).padStart(6, "0");
    await page.getByLabel(/^Código de verificación/).fill(wrong);
    await page.getByRole("button", { name: "Verificar y entrar" }).click();
    await page.getByText("El código no es correcto o ya se ha usado.").waitFor();
    assert.equal(await page.getByRole("heading", { name: "Mi legado" }).count(), 0);
    await page.getByLabel(/^Código de verificación/).fill(totp(secret, 1)); // el de la activación ya está gastado
    await page.getByRole("button", { name: "Verificar y entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();

    // Sin el móvil: un código de respaldo sirve una vez
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(newPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByLabel(/^Código de verificación/).fill(backup[0]);
    await page.getByRole("button", { name: "Verificar y entrar" }).click();
    await page.getByRole("heading", { name: "Mi legado" }).waitFor();
  });

  await step("versión real: sin recuperación asistida, se explica cómo entrar con los códigos de respaldo", async () => {
    await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
    await page.getByLabel(/^Correo electrónico/).fill(email);
    await page.getByLabel(/^Contraseña/).fill(newPassword);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("heading", { name: "Verificación en dos pasos" }).waitFor().catch(async (e) => {
      throw new Error(`${e.message}\nPanel: ${(await page.locator(".access__panel").innerText()).slice(0, 500)}`);
    });
    await page.getByRole("button", { name: "He perdido el móvil y los códigos de respaldo" }).click();
    await page.getByRole("heading", { name: "Recuperación asistida" }).waitFor();
    const text = await page.getByTestId("mfa-lost").innerText();
    assert.match(text, /no hay recuperación asistida[\s\S]*códigos de respaldo/);
    assert.equal(await page.getByRole("button", { name: "Pedir la recuperación asistida" }).count(), 0);
    await axe("recuperación asistida (versión real)");
    await page.getByRole("button", { name: "Volver al código" }).click();
    await page.getByRole("heading", { name: "Verificación en dos pasos" }).waitFor();
    await page.getByRole("button", { name: "Volver a iniciar sesión" }).click();
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
  });

  await step("las pantallas nuevas no tienen problemas de accesibilidad (axe-core)", async () => {
    assert.deepEqual(axeProblems, []);
  });
} finally {
  await app.close();
  await stopBackend(backend);
}

rmSync(userData, { recursive: true, force: true });
const failed = results.filter(([s]) => s !== "ok").length;
console.log(`\n${results.length - failed} de ${results.length} comprobaciones correctas.`);
process.exit(failed ? 1 : 0);
