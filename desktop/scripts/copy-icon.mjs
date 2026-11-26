// Copia el icono de la app (fuente única: design/icons/) junto al proceso principal compilado.
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../design/icons/icon.png", import.meta.url));
const to = fileURLToPath(new URL("../dist-electron/icon.png", import.meta.url));
mkdirSync(fileURLToPath(new URL("../dist-electron/", import.meta.url)), { recursive: true });
copyFileSync(from, to);
