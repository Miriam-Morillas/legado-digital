/**
 * Validación de lo que llega por IPC desde el renderer (defensa en profundidad: si la interfaz se viera
 * comprometida, solo podría pedir operaciones concretas con datos acotados). El backend vuelve a validarlo todo.
 */
import {
  ACTIONS,
  CATEGORIES,
  type DocumentMeta,
  type InventoryInput,
  type InventoryQuery,
  type PackageInput,
  type PersonInput,
} from "../shared/types";

export class InvalidInput extends Error {}

export function str(value: unknown, max: number, { trim = true, required = false } = {}): string {
  if (typeof value !== "string") throw new InvalidInput("Texto no válido.");
  const out = trim ? value.trim() : value;
  if (out.length > max) throw new InvalidInput("Texto demasiado largo.");
  if (required && !out) throw new InvalidInput("Falta un dato obligatorio.");
  return out;
}

export function positiveId(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new InvalidInput("Identificador no válido.");
  return value;
}

const INVENTORY_LIMITS: Record<keyof InventoryInput, number> = {
  name: 120,
  category: 30,
  service_url: 500,
  instructions: 5000,
  action: 30,
  responsible: 120,
  access_hint: 300,
  last_reviewed_on: 10,
};

/** Solo campos conocidos; categoría y acción de la lista cerrada; fecha AAAA-MM-DD o null. */
export function inventoryChanges(value: unknown, { partial }: { partial: boolean }): Partial<InventoryInput> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new InvalidInput("Datos no válidos.");
  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(INVENTORY_LIMITS) as (keyof InventoryInput)[]) {
    if (!(key in input)) {
      if (!partial && (key === "name" || key === "category")) throw new InvalidInput("Faltan datos obligatorios.");
      continue;
    }
    const raw = input[key];
    if (key === "last_reviewed_on") {
      if (raw === null || raw === "") out[key] = null;
      else if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) out[key] = raw;
      else throw new InvalidInput("Fecha no válida.");
    } else if (key === "category") {
      if (typeof raw !== "string" || !(raw in CATEGORIES)) throw new InvalidInput("Categoría no válida.");
      out[key] = raw;
    } else if (key === "action") {
      if (typeof raw !== "string" || !(raw in ACTIONS)) throw new InvalidInput("Acción no válida.");
      out[key] = raw;
    } else {
      // El backend da el mensaje adecuado si el nombre queda vacío; aquí solo se acota.
      out[key] = str(raw, INVENTORY_LIMITS[key], { trim: key !== "instructions" });
    }
  }
  return out as Partial<InventoryInput>;
}

/** Persona de confianza: solo nombre, correo, relación y si puede recibir paquetes. Estado y vínculo los decide el servidor. */
export function personChanges(value: unknown, { partial }: { partial: boolean }): Partial<PersonInput> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new InvalidInput("Datos no válidos.");
  const input = value as Record<string, unknown>;
  const out: Partial<PersonInput> = {};
  if ("name" in input) out.name = str(input.name, 120);
  else if (!partial) throw new InvalidInput("Faltan datos obligatorios.");
  if ("email" in input) out.email = str(input.email, 254);
  else if (!partial) throw new InvalidInput("Faltan datos obligatorios.");
  if ("relationship" in input) out.relationship = str(input.relationship, 80);
  if ("can_receive" in input) {
    if (typeof input.can_receive !== "boolean") throw new InvalidInput("Valor no válido.");
    out.can_receive = input.can_receive;
  }
  return out;
}

/** Datos descriptivos de un documento: título (120) y descripción (1000). Nada más. */
export function documentMeta(value: unknown, { partial }: { partial: boolean }): Partial<DocumentMeta> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new InvalidInput("Datos no válidos.");
  const input = value as Record<string, unknown>;
  const out: Partial<DocumentMeta> = {};
  if ("title" in input) out.title = str(input.title, 120);
  else if (!partial) throw new InvalidInput("Falta el título.");
  if ("description" in input) out.description = str(input.description, 1000, { trim: false });
  return out;
}

/** Paquete: título, destinatario (id o null), mensaje y listas de ids. Como mucho 100 de cada. */
export function packageChanges(value: unknown, { partial }: { partial: boolean }): Partial<PackageInput> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new InvalidInput("Datos no válidos.");
  const input = value as Record<string, unknown>;
  const out: Partial<PackageInput> = {};
  if ("title" in input) out.title = str(input.title, 120);
  else if (!partial) throw new InvalidInput("Falta el título.");
  if ("recipient" in input) out.recipient = input.recipient === null ? null : positiveId(input.recipient);
  if ("message" in input) out.message = str(input.message, 10_000, { trim: false });
  if ("secret_label" in input) out.secret_label = str(input.secret_label, 80);
  if ("secret_note" in input) out.secret_note = str(input.secret_note, 2000, { trim: false });
  if ("remove_secret" in input) {
    if (typeof input.remove_secret !== "boolean") throw new InvalidInput("Valor no válido.");
    out.remove_secret = input.remove_secret;
  }
  for (const key of ["documents", "inventory_items"] as const) {
    if (!(key in input)) continue;
    const list = input[key];
    if (!Array.isArray(list) || list.length > 100) throw new InvalidInput("Selección no válida.");
    out[key] = list.map(positiveId);
  }
  return out;
}

/** Código de invitación: letras, números, guiones y espacios; como mucho 40 caracteres. */
export function invitationCode(value: unknown): string {
  const code = str(value, 40, { required: true });
  if (!/^[A-Za-z0-9\s-]+$/.test(code)) throw new InvalidInput("El código solo tiene letras, números y guiones.");
  return code;
}

/**
 * Filtros que viajan al servidor: solo categoría y acción (valores de una lista cerrada). El texto de búsqueda NO se
 * envía: iría en la dirección de la petición y quedaría en los registros del servidor. Se filtra aquí (searchInventory).
 */
export function inventoryQuery(value: unknown): string {
  const params = new URLSearchParams();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const q = value as InventoryQuery;
    if (typeof q.category === "string" && q.category in CATEGORIES) params.set("category", q.category);
    if (typeof q.action === "string" && q.action in ACTIONS) params.set("action", q.action);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Texto de búsqueda normalizado (como mucho 100 caracteres), o "" si no hay. */
export function searchText(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const q = (value as InventoryQuery).q;
  return typeof q === "string" ? q.trim().slice(0, 100) : "";
}

/** Mismos campos que buscaba el servidor: nombre, dirección, instrucciones y responsable (sin distinguir mayúsculas). */
export function searchInventory<T extends { name: string; service_url: string; instructions: string; responsible: string }>(items: T[], text: string): T[] {
  const needle = text.toLocaleLowerCase("es");
  if (!needle) return items;
  return items.filter((i) => [i.name, i.service_url, i.instructions, i.responsible].some((f) => (f ?? "").toLocaleLowerCase("es").includes(needle)));
}
