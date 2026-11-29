// Sensor: las huellas SHA-256 que publica la documentación coinciden con los archivos reales.
//   docs/notas-version-0.1.0.md  ↔  desktop/release/<archivo>        (si el archivo está en este equipo)
//   desktop/release/para-lubuntu/SHA256SUMS.txt  ↔  los paquetes de esa carpeta y las notas de versión
//   (web/data/releases.json ↔ web/downloads ya lo comprueba web/build.mjs)
// Uso: npm run check:huellas   → sale con código 1 si algo no coincide.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const release = path.join(root, "desktop", "release");
const sha = (file) =>
  new Promise((ok, ko) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("end", () => ok(h.digest("hex")))
      .on("error", ko);
  });

const fallos = [];
let revisadas = 0;
async function compara(origen, archivo, esperada) {
  if (!existsSync(archivo)) {
    console.log(`(sin comprobar) ${path.relative(root, archivo)}: no está en este equipo`);
    return;
  }
  const real = await sha(archivo);
  revisadas++;
  if (real !== esperada) fallos.push(`${origen}: ${path.basename(archivo)} anota ${esperada.slice(0, 12)}… y el archivo es ${real.slice(0, 12)}…`);
  else console.log(`ok  ${origen}: ${path.basename(archivo)}`);
}

const notas = readFileSync(path.join(root, "docs", "notas-version-0.1.0.md"), "utf8");
const filas = [...notas.matchAll(/\|\s*`([^`]+\.(?:exe|deb|AppImage))`[^\n]*?`([0-9a-f]{64})`/g)];
if (filas.length === 0) fallos.push("notas de versión: no se ha encontrado ninguna fila con archivo y SHA-256");
const anotada = new Map(filas.map(([, file, hash]) => [file, hash]));
for (const [file, hash] of anotada) await compara("notas de versión", path.join(release, file), hash);

const sums = path.join(release, "para-lubuntu", "SHA256SUMS.txt");
if (existsSync(sums)) {
  for (const line of readFileSync(sums, "utf8").split(/\r?\n/).filter(Boolean)) {
    const [hash, raw] = line.trim().split(/\s+/);
    if (!/^[0-9a-f]{64}$/.test(hash ?? "") || !raw) {
      fallos.push(`SHA256SUMS del USB: línea mal formada «${line.trim()}»`);
      continue;
    }
    const name = raw.replace(/^\*/, "");
    if (!anotada.has(name)) {
      console.log(`(sin comprobar) USB: ${name} no está en las notas de versión de esta entrega`);
      continue;
    }
    await compara("SHA256SUMS del USB", path.join(release, "para-lubuntu", name), hash);
    // Cada paquete del USB debe ser exactamente el de su fila en las notas de versión
    if (anotada.get(name) !== hash) fallos.push(`USB: ${name} no es la versión anotada para ese archivo en las notas de versión`);
  }
}

if (revisadas === 0) fallos.push("no se ha podido comprobar ninguna huella: no hay paquetes en desktop/release (constrúyelos o cópialos antes)");
if (fallos.length) {
  console.error(`\n${fallos.length} problema(s) con las huellas:\n- ${fallos.join("\n- ")}`);
  process.exit(1);
}
console.log(`\n${revisadas} huellas comprobadas; todas coinciden.`);
