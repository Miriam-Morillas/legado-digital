import { readFileSync, rmSync, writeFileSync } from "node:fs";

import type { Persistence } from "../shared/types";

/** Cifrado con el almacén del sistema. En la app es `safeStorage` de Electron; en las pruebas, un doble. */
export interface SecretBox {
  /** true solo si el cifrado está respaldado por el sistema (no el modo «basic_text» de Linux). */
  isSecure(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

type SafeStorageLike = {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?: () => string;
  encryptString(plain: string): Buffer;
  decryptString(data: Buffer): string;
};

export function safeStorageBox(safeStorage: SafeStorageLike, platform = process.platform): SecretBox {
  return {
    isSecure() {
      if (!safeStorage.isEncryptionAvailable()) return false;
      // En Linux, sin llavero (GNOME Keyring, KWallet) Electron cifra con una clave fija: no cuenta como seguro.
      if (platform === "linux" && safeStorage.getSelectedStorageBackend?.() === "basic_text") return false;
      return true;
    },
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (data) => safeStorage.decryptString(data),
  };
}

interface Saved {
  v: 1;
  url: string;
  token: string;
}

/**
 * Guarda el token de sesión cifrado con el almacén del sistema, ligado a la dirección del backend.
 * Si no hay almacén seguro, el token vive solo en memoria: nunca se escribe en texto plano.
 */
export class TokenStore {
  private memory: { url: string; token: string } | null = null;

  constructor(
    private readonly file: string,
    private readonly box: SecretBox,
  ) {}

  get persistence(): Persistence {
    return this.box.isSecure() ? "secure" : "memory_only";
  }

  /** Token para `url`, o null. Un archivo dañado, ilegible o de otro servidor se descarta. */
  load(url: string): string | null {
    if (this.memory) return this.memory.url === url ? this.memory.token : null;
    if (!this.box.isSecure()) return null;
    let raw: Buffer;
    try {
      raw = readFileSync(this.file);
    } catch {
      return null;
    }
    try {
      const saved = JSON.parse(this.box.decrypt(raw)) as Partial<Saved>;
      if (saved.v !== 1 || typeof saved.token !== "string" || typeof saved.url !== "string") throw new Error("formato");
      if (saved.url !== url) {
        this.clear(); // el token es de otro servidor: no se envía a este
        return null;
      }
      this.memory = { url: saved.url, token: saved.token };
      return saved.token;
    } catch {
      this.clear();
      return null;
    }
  }

  save(url: string, token: string): Persistence {
    this.memory = { url, token };
    if (!this.box.isSecure()) {
      this.removeFile();
      return "memory_only";
    }
    const data: Saved = { v: 1, url, token };
    writeFileSync(this.file, this.box.encrypt(JSON.stringify(data)), { mode: 0o600 });
    return "secure";
  }

  clear(): void {
    this.memory = null;
    this.removeFile();
  }

  private removeFile(): void {
    try {
      rmSync(this.file, { force: true });
    } catch {
      /* si no se puede borrar, al menos ya no está en memoria */
    }
  }
}
