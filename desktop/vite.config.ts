import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const BRAND_FILE = fileURLToPath(new URL("../config/brand.json", import.meta.url));

/** Convierte "azulProfundo" en "--c-azul-profundo", igual que web/tokens.css. */
function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
}

/** `virtual:brand.css`: variables de color generadas desde config/brand.json (fuente única de la marca). */
function brandTokens(): Plugin {
  const id = "virtual:brand.css";
  const resolved = "\0" + id + "?.css";
  return {
    name: "legado-brand-tokens",
    resolveId: (source) => (source === id ? resolved : null),
    load(source) {
      if (source !== resolved) return null;
      this.addWatchFile(BRAND_FILE);
      const brand = JSON.parse(readFileSync(BRAND_FILE, "utf8")) as { colors: Record<string, string> };
      const vars = Object.entries(brand.colors)
        .map(([key, value]) => {
          if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error(`Color no válido en brand.json: ${key}`);
          return `  --c-${kebab(key)}: ${value};`;
        })
        .join("\n");
      return `:root {\n${vars}\n}\n`;
    },
  };
}

export default defineConfig({
  root: "src/renderer",
  base: "./",
  plugins: [react(), brandTokens()],
  build: {
    outDir: "../../dist",
    emptyOutDir: true,
    target: "chrome130",
    // Sin módulos en línea ni data: URLs que choquen con la CSP.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
  server: { fs: { allow: [".."] } },
});
