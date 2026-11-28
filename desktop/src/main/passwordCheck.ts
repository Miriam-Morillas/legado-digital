/**
 * Comprobación de contraseñas expuestas (CLAUDE.md, regla 13; SECURITY §6 ter). Solo se ejecuta en el proceso principal:
 * el renderer no tiene red (CSP `connect-src 'none'`) y nunca calcula hashes.
 *
 * 1. Lista local (sin conexión): patrones obvios propios de este proyecto (ver commonPasswords.ts).
 * 2. Pwned Passwords por rango, solo cuando la persona pulsa «Comprobar en filtraciones conocidas»:
 *    se calcula el SHA-1 aquí, se envían solo sus 5 primeros caracteres y el sufijo se compara en este equipo
 *    (k-anonimato). Nunca se envía la contraseña ni el hash completo, ni se escriben en registros.
 *
 * Este módulo no importa Electron, para poder probarlo con una petición simulada.
 */
import { createHash } from "node:crypto";

import type { PasswordCheck } from "../shared/types";
import { isCommonPassword } from "./commonPasswords";

export const PWNED_RANGE_URL = "https://api.pwnedpasswords.com/range/";
export const PWNED_SOURCE = "Pwned Passwords (Have I Been Pwned), consulta por rango";
export const LOCAL_SOURCE = "Lista local de contraseñas comunes incluida en la app";
/** User-Agent genérico: el servicio pide uno, pero no lleva datos de la persona ni del equipo. */
export const USER_AGENT = "Legado-Digital-comprobacion-de-contrasenas";
const TIMEOUT_MS = 6_000;
/** Una respuesta de rango real ocupa unos 30-40 KB (con relleno, algo más). Por encima de esto no se lee. */
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_PASSWORD_LENGTH = 256;

export type RangeFetch = (
  url: string,
  init: { method: "GET"; headers: Record<string, string>; redirect: "error"; signal: AbortSignal; cache: "no-store" },
) => Promise<{ ok: boolean; status: number; body?: ReadableStream<Uint8Array> | null; text(): Promise<string> }>;

/** Lee el cuerpo sin pasar del límite: si es mayor, deja de leer y devuelve null. */
async function readLimited(response: Awaited<ReturnType<RangeFetch>>, maxBytes: number): Promise<string | null> {
  if (!response.body) {
    const text = await response.text();
    return Buffer.byteLength(text, "utf8") > maxBytes ? null : text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface PasswordCheckDeps {
  fetch?: RangeFetch;
  timeoutMs?: number;
  now?: () => Date;
}

/** SHA-1 en hexadecimal y en mayúsculas, como lo usa Pwned Passwords. */
export function sha1Hex(password: string): string {
  return createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
}

/** Divide el hash: los 5 primeros caracteres (lo único que sale del equipo) y el resto (se queda aquí). */
export function splitHash(hash: string): { prefix: string; suffix: string } {
  if (!/^[0-9A-F]{40}$/.test(hash)) throw new Error("Hash no válido.");
  return { prefix: hash.slice(0, 5), suffix: hash.slice(5) };
}

/**
 * Busca el sufijo en una respuesta de rango («SUFIJO:RECUENTO» por línea). Las líneas de relleno
 * (`Add-Padding: true`) llevan recuento 0 y se ignoran. Devuelve null si la respuesta no tiene el formato esperado.
 */
export function countInRange(body: string, suffix: string): number | null {
  let found = 0;
  let lines = 0;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([0-9A-Fa-f]{35}):(\d{1,10})$/.exec(line);
    if (!m) return null;
    lines++;
    const count = Number(m[2]);
    if (count === 0) continue;
    if (m[1].toUpperCase() === suffix) found = count;
  }
  // Una respuesta real nunca viene vacía (con relleno, menos aún): vacía no es «sin coincidencias», es no comprobado.
  return lines === 0 ? null : found;
}

function checkedAt(deps: PasswordCheckDeps): string {
  return (deps.now ?? (() => new Date()))().toISOString();
}

/** Devuelve la contraseña o el motivo por el que no se puede revisar. */
function validPassword(password: unknown): { pw: string } | { message: string } {
  if (typeof password !== "string" || password.length === 0) return { message: "Escribe una contraseña para revisarla." };
  if (password.length > MAX_PASSWORD_LENGTH) return { message: `Es demasiado larga para revisarla aquí (más de ${MAX_PASSWORD_LENGTH} caracteres).` };
  return { pw: password };
}

/** Solo en el equipo, sin conexión. */
export function checkLocal(password: unknown, deps: PasswordCheckDeps = {}): PasswordCheck {
  const v = validPassword(password);
  const at = checkedAt(deps);
  if ("message" in v) return { kind: "invalid", message: v.message, checkedAt: at, source: LOCAL_SOURCE };
  return isCommonPassword(v.pw)
    ? { kind: "common", checkedAt: at, source: LOCAL_SOURCE }
    : { kind: "not-common", checkedAt: at, source: LOCAL_SOURCE };
}

/** Pwned Passwords por rango. Cualquier fallo (sin conexión, tiempo agotado, respuesta rara) es «no se ha podido comprobar». */
export async function checkBreaches(password: unknown, deps: PasswordCheckDeps = {}): Promise<PasswordCheck> {
  const v = validPassword(password);
  if ("message" in v) return { kind: "invalid", message: v.message, checkedAt: checkedAt(deps), source: PWNED_SOURCE };
  const { prefix, suffix } = splitHash(sha1Hex(v.pw));
  const unavailable = (): PasswordCheck => ({ kind: "unavailable", checkedAt: checkedAt(deps), source: PWNED_SOURCE });
  const signal = AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS);
  try {
    const response = await (deps.fetch ?? (globalThis.fetch as unknown as RangeFetch))(PWNED_RANGE_URL + prefix, {
      method: "GET",
      headers: { "Add-Padding": "true", "User-Agent": USER_AGENT },
      redirect: "error",
      signal,
      cache: "no-store",
    });
    if (!response.ok) return unavailable();
    const body = await readLimited(response, MAX_RESPONSE_BYTES);
    if (body === null) return unavailable();
    const count = countInRange(body, suffix);
    if (count === null) return unavailable();
    return count > 0
      ? { kind: "pwned", count, checkedAt: checkedAt(deps), source: PWNED_SOURCE }
      : { kind: "not-found", checkedAt: checkedAt(deps), source: PWNED_SOURCE };
  } catch {
    // Sin detalles: el mensaje de error podría incluir la dirección consultada y no aporta nada a la persona.
    return unavailable();
  }
}
