import type { ApiError, ApiResult } from "../shared/types";

const MAX_BODY_BYTES = 2 * 1024 * 1024;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  token?: string | null;
  /** Recibe la cookie de sesión que envíe el servidor: el token nuevo o renovado, o null si la borra. */
  onSessionCookie?: (token: string | null) => void;
}

const SESSION_COOKIE = /^(?:__Host-)?session=([^;]*)(.*)$/i;

/**
 * Lee la cookie de sesión de una respuesta (manual «Login y sesiones»). Devuelve el token, null si el servidor la
 * borra (valor vacío o fecha pasada) o undefined si la respuesta no trae cookie de sesión.
 */
export function sessionCookieFrom(response: Response): string | null | undefined {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const all = headers.getSetCookie ? headers.getSetCookie() : [headers.get("set-cookie") ?? ""];
  for (const raw of all) {
    const m = SESSION_COOKIE.exec(raw.trim());
    if (!m) continue;
    const value = m[1];
    const expires = /;\s*expires=([^;]+)/i.exec(m[2])?.[1];
    const maxAge = /;\s*max-age=(-?\d+)/i.exec(m[2])?.[1];
    if (!value || maxAge === "0" || (expires && Date.parse(expires) <= Date.now())) return null;
    return value;
  }
  return undefined;
}

/** La sesión viaja en la cabecera Cookie, como en un navegador; la interfaz nunca la ve. */
function sessionHeader(token: string | null | undefined): Record<string, string> {
  return token ? { Cookie: `session=${token}` } : {};
}

/**
 * Llama a la API del backend desde el proceso principal. El renderer nunca ve la sesión.
 * Sin redirecciones, con tiempo máximo y con límite de tamaño de respuesta. La cookie de sesión la gestiona
 * Session (session.ts), no el almacén de cookies de Electron.
 */
export async function apiRequest<T>(
  baseUrl: string,
  options: RequestOptions,
  deps: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<ApiResult<T>> {
  if (!options.path.startsWith("/api/v1/")) {
    return { ok: false, error: { kind: "invalid_input", message: "Ruta de la API no permitida." } };
  }
  const headers: Record<string, string> = { Accept: "application/json", ...sessionHeader(options.token) };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const timeoutMs = deps.timeoutMs ?? 10_000;

  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(baseUrl + options.path, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return fail("timeout", "El servidor ha tardado demasiado en responder. Vuelve a intentarlo.");
    }
    return fail("network", "No se puede conectar con el servidor. Comprueba que está en marcha.");
  }

  const cookie = sessionCookieFrom(response);
  if (cookie !== undefined) options.onSessionCookie?.(cookie);
  if (response.status === 204) return { ok: true, data: null as T };
  const body = await readJson(response);

  if (response.ok) {
    if (body === undefined) return fail("server", "El servidor ha enviado una respuesta que la app no entiende.");
    return { ok: true, data: body as T };
  }
  return { ok: false, error: toApiError(response.status, body) };
}

/** Subida multipart (documentos). Mismas protecciones que apiRequest; tiempo mayor por el tamaño. */
export async function apiUpload<T>(
  baseUrl: string,
  path: string,
  token: string,
  form: FormData,
  deps: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<ApiResult<T>> {
  return rawCall<T>(baseUrl, path, { method: "POST", body: form, token }, deps.fetch, deps.timeoutMs ?? 120_000, false);
}

/** Descarga binaria (documentos). Devuelve los bytes; los errores llegan en JSON como en el resto de la API. */
export async function apiDownload(
  baseUrl: string,
  path: string,
  token: string,
  deps: { fetch?: FetchLike; timeoutMs?: number; maxBytes?: number } = {},
): Promise<ApiResult<Buffer>> {
  return rawCall<Buffer>(baseUrl, path, { method: "GET", token }, deps.fetch, deps.timeoutMs ?? 120_000, true, deps.maxBytes);
}

async function rawCall<T>(
  baseUrl: string,
  path: string,
  opts: { method: "GET" | "POST"; body?: FormData; token: string },
  fetchImpl: FetchLike | undefined,
  timeoutMs: number,
  binary: boolean,
  maxBytes = 25 * 1024 * 1024,
): Promise<ApiResult<T>> {
  if (!path.startsWith("/api/v1/")) return fail("invalid_input", "Ruta de la API no permitida.");
  let response: Response;
  try {
    response = await (fetchImpl ?? fetch)(baseUrl + path, {
      method: opts.method,
      headers: { Accept: binary ? "*/*" : "application/json", ...sessionHeader(opts.token) },
      body: opts.body,
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") return fail("timeout", "El servidor ha tardado demasiado. Vuelve a intentarlo.");
    return fail("network", "No se puede conectar con el servidor. Comprueba que está en marcha.");
  }
  if (!response.ok) return { ok: false, error: toApiError(response.status, await readJson(response)) };
  if (!binary) {
    const body = await readJson(response);
    return body === undefined ? fail("server", "Respuesta inesperada del servidor.") : { ok: true, data: body as T };
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return fail("server", "El archivo recibido es mayor de lo permitido.");
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > maxBytes) return fail("server", "El archivo recibido es mayor de lo permitido.");
  return { ok: true, data: data as T };
}

export function toApiError(status: number, body: unknown): ApiError {
  // Formato único del servidor (SPEC §13.1): { error: texto, code?, fields? }. Se admite también el antiguo { detail }.
  const detail = isRecord(body)
    ? typeof body.error === "string" && (typeof body.code === "string" || !/^[a-z_]+$/.test(body.error))
      ? body.error
      : typeof body.detail === "string"
        ? body.detail
        : undefined
    : undefined;
  if (status === 401 && isRecord(body) && body.code === "invalid_credentials" && detail) return { kind: "validation", message: detail };
  if (status === 400) {
    const fields = isRecord(body) ? fieldErrors(body) : undefined;
    return {
      kind: "validation",
      message: detail ?? (fields && Object.keys(fields).length ? "Revisa los campos marcados." : "Los datos no son válidos."),
      ...(fields && Object.keys(fields).length ? { fields } : {}),
    };
  }
  if (status === 401) return { kind: "unauthorized", message: "Tu sesión ha caducado o se ha cerrado. Inicia sesión de nuevo." };
  if (status === 403) return { kind: "forbidden", message: detail ?? "Tu cuenta no tiene permiso para hacer esto." };
  if (status === 404) return { kind: "not_found", message: detail ?? "No se ha encontrado. Puede que se haya eliminado." };
  if (status === 409) return { kind: "conflict", message: detail ?? "No se puede hacer en el estado actual." };
  if (status === 429) {
    return { kind: "throttled", message: "Demasiados intentos seguidos. Espera un minuto y vuelve a probar." };
  }
  if (status === 503 && detail) return { kind: "server", message: detail };
  if (status === 500 && isRecord(body) && (body.code === "integrity_error" || body.error === "integrity_error") && detail) return { kind: "server", message: detail };
  return { kind: "server", message: `El servidor ha tenido un problema (HTTP ${status}). Vuelve a intentarlo más tarde.` };
}

function fieldErrors(body: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const source = isRecord(body.fields) ? body.fields : body;
  for (const [key, value] of Object.entries(source)) {
    // `code` puede ser el identificador del error (texto) o un campo del formulario (lista de mensajes)
    if (key === "error" || key === "detail" || key === "fields" || (key === "code" && !Array.isArray(value))) continue;
    if (Array.isArray(value)) {
      const messages = value.filter((v): v is string => typeof v === "string").slice(0, 5);
      if (messages.length) out[key] = messages.map((m) => m.slice(0, 300));
    }
  }
  return out;
}

function fail(kind: ApiError["kind"], message: string): { ok: false; error: ApiError } {
  return { ok: false, error: { kind, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** undefined si no es JSON válido o es demasiado grande. */
async function readJson(response: Response): Promise<unknown> {
  if (!(response.headers.get("content-type") ?? "").includes("application/json")) return undefined;
  try {
    const text = await response.text();
    if (text.length > MAX_BODY_BYTES) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
