import { BackendStatus, HEALTH_PATH, SUPPORTED_API_VERSION } from "../shared/types";

export const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_BODY_BYTES = 64 * 1024;

export type ParsedUrl = { ok: true; url: string } | { ok: false; url: string; reason: string };

/**
 * Valida la dirección del backend (SPEC D-09, SECURITY §6).
 * HTTP solo se admite en el propio equipo; fuera de él, HTTPS. Sin usuario ni contraseña en la URL.
 */
export function parseBackendUrl(raw: string | undefined): ParsedUrl {
  const value = (raw ?? "").trim() || DEFAULT_BACKEND_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, url: value, reason: "no es una dirección web" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, url: value, reason: "debe empezar por http:// o https://" };
  }
  if (url.username || url.password) {
    return { ok: false, url: value, reason: "no puede incluir usuario ni contraseña" };
  }
  if (url.search || url.hash) {
    return { ok: false, url: value, reason: "no puede incluir parámetros (?) ni fragmentos (#)" };
  }
  if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) {
    return { ok: false, url: value, reason: "fuera de este equipo hay que usar https://" };
  }
  const normalized = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return { ok: true, url: normalized };
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Consulta /api/v1/health/ y traduce el resultado a un mensaje útil para la persona usuaria. */
export async function checkBackend(
  rawUrl: string | undefined,
  options: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<BackendStatus> {
  const parsed = parseBackendUrl(rawUrl);
  if (!parsed.ok) {
    return {
      kind: "invalid_config",
      url: parsed.url,
      message: `La dirección del servidor configurada no es válida: ${parsed.reason}. Revisa la variable LEGADO_BACKEND_URL.`,
    };
  }
  const url = parsed.url;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5000;

  let response: Response;
  try {
    response = await doFetch(url + HEALTH_PATH, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        kind: "timeout",
        url,
        message: `El servidor en ${url} no ha respondido en ${Math.round(timeoutMs / 1000)} segundos. Puede estar arrancando o sobrecargado; vuelve a intentarlo en un momento.`,
      };
    }
    return {
      kind: "unreachable",
      url,
      message: `No se puede conectar con el servidor en ${url}. Comprueba que el backend está en marcha y que la dirección es correcta.`,
    };
  }

  const body = await readJson(response);
  const looksLikeOurs =
    body !== null && body.service === "legado-digital-backend" && typeof body.api_version === "number";

  if (!looksLikeOurs) {
    if (!response.ok) {
      return {
        kind: "http_error",
        url,
        httpStatus: response.status,
        message: `El servidor ha respondido con un error (HTTP ${response.status}). Revisa que la dirección apunta al backend de Legado Digital.`,
      };
    }
    return {
      kind: "incompatible",
      url,
      message: `En ${url} responde un servicio que no es el backend de Legado Digital. Revisa la dirección configurada.`,
    };
  }
  if (body.api_version !== SUPPORTED_API_VERSION) {
    return {
      kind: "incompatible",
      url,
      message: `El servidor usa la versión ${body.api_version} de la API y esta app necesita la versión ${SUPPORTED_API_VERSION}. Actualiza la app o el servidor para que coincidan.`,
    };
  }
  if (response.status === 503 || body.database !== "ok") {
    return {
      kind: "degraded",
      url,
      httpStatus: response.status,
      message: "El servidor responde, pero su base de datos no está disponible. Comprueba que PostgreSQL está en marcha.",
    };
  }
  if (!response.ok || body.status !== "ok") {
    return {
      kind: "http_error",
      url,
      httpStatus: response.status,
      message: `El servidor ha respondido con un error (HTTP ${response.status}).`,
    };
  }
  return { kind: "ok", url, apiVersion: body.api_version, demoMode: body.demo_mode === true, mode: body.mode === "real" ? "real" : "demo" };
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  if (!(response.headers.get("content-type") ?? "").includes("application/json")) return null;
  try {
    const text = await response.text();
    if (text.length > MAX_BODY_BYTES) return null;
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
