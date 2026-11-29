import type {
  AccountInfo,
  AlertSource,
  ActivityEvent,
  ApiResult,
  AuthState,
  Continuity,
  DocumentItem,
  ReceivedDetail,
  ReceivedSummary,
  ReviewCase,
  InventoryInput,
  InventoryItem,
  InventoryQuery,
  InvitationPreview,
  Package,
  Projection,
  ReadinessIssue,
  PolicyInfo,
  ServiceInfo,
  TrustedByEntry,
  TrustedPerson,
  GuidanceContent,
  GuidanceTask,
  SecurityAlert,
  User,
  MfaPending,
  MfaSetup,
  MfaRecoveryItem,
  MfaStatus,
} from "../shared/types";
import { DOCUMENT_MAX_BYTES } from "../shared/types";
import { apiDownload, apiRequest, apiUpload, type RequestOptions } from "./api";
import { parseBackendUrl } from "./backend";
import type { TokenStore } from "./tokenStore";
import {
  documentMeta,
  InvalidInput,
  inventoryChanges,
  inventoryQuery,
  invitationCode,
  packageChanges,
  personChanges,
  positiveId,
  searchInventory,
  searchText,
  str,
} from "./validate";

type Requester = typeof apiRequest;

/** Respuesta de login, registro y segundo paso: solo el usuario público. La sesión llega en la cookie. */
interface TokenResponse {
  user: User;
}

/**
 * Sesión de la app en el proceso principal: obtiene, guarda, usa y revoca el token (SPEC T-01).
 * Todas las operaciones devuelven ApiResult; nunca lanzan hacia el renderer.
 */
/** Acceso a archivos del equipo, solo desde el proceso principal y con los diálogos del sistema. */
export interface FileAccess {
  /** Archivo elegido por la persona, o null si cancela. Rechaza archivos mayores que maxBytes sin leerlos. */
  pickFile(maxBytes: number): Promise<{ name: string; data: Buffer } | null | "too_large">;
  /** Guarda donde elija la persona. false si cancela. */
  saveFile(suggestedName: string, data: Buffer): Promise<boolean>;
}

export class Session {
  constructor(
    private readonly rawUrl: string | undefined,
    private readonly store: TokenStore,
    private readonly request: Requester = apiRequest,
    private readonly io: { files?: FileAccess; upload?: typeof apiUpload; download?: typeof apiDownload } = {},
  ) {}

  /** Para subidas y descargas: misma comprobación de sesión que call() y borra el token ante un 401. */
  private async withToken<T>(fn: (base: string, token: string) => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    const base = this.baseUrl;
    if (!base) return { ok: false, error: { kind: "invalid_input", message: "La dirección del servidor no es válida." } };
    const token = this.store.load(base);
    if (!token) return { ok: false, error: { kind: "unauthorized", message: "Inicia sesión para continuar." } };
    const result = await fn(base, token);
    if (!result.ok && result.error.kind === "unauthorized") this.store.clear();
    return result;
  }

  private get baseUrl(): string | null {
    const parsed = parseBackendUrl(this.rawUrl);
    return parsed.ok ? parsed.url : null;
  }

  /**
   * withToken: true = exige sesión; false = pública, sin cookie; "rotate" = pública que envía la cookie anterior
   * (si la hay) para que el servidor la invalide al crear la nueva (rotación de sesión del manual).
   * La cookie de sesión que devuelva el servidor se guarda cifrada o se borra aquí.
   */
  private async call<T>(options: Omit<RequestOptions, "token" | "onSessionCookie">, withToken: boolean | "rotate" = true): Promise<ApiResult<T>> {
    const base = this.baseUrl;
    if (!base) return { ok: false, error: { kind: "invalid_input", message: "La dirección del servidor no es válida." } };
    const token = withToken === false ? null : this.store.load(base);
    if (withToken === true && !token) {
      return { ok: false, error: { kind: "unauthorized", message: "Inicia sesión para continuar." } };
    }
    const onSessionCookie = (value: string | null) => (value ? this.store.save(base, value) : this.store.clear());
    const result = await this.request<T>(base, { ...options, token, onSessionCookie });
    if (!result.ok && result.error.kind === "unauthorized" && withToken === true) this.store.clear();
    return result;
  }

  private async guard<T>(fn: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof InvalidInput) return { ok: false, error: { kind: "invalid_input", message: error.message } };
      return { ok: false, error: { kind: "server", message: "Error inesperado en la app. Vuelve a intentarlo." } };
    }
  }

  async authState(): Promise<AuthState> {
    const persistence = this.store.persistence;
    const base = this.baseUrl;
    if (!base || !this.store.load(base)) return { state: "signed_out", persistence };
    const me = await this.call<{ user: User }>({ method: "GET", path: "/api/v1/auth/me/" });
    if (me.ok) return { state: "signed_in", user: me.data.user, persistence };
    if (me.error.kind === "unauthorized") return { state: "signed_out", persistence };
    return { state: "unverified", persistence, message: me.error.message };
  }

  /** Tras login, registro o segundo paso: la cookie ya se ha guardado en call(); aquí solo se comprueba. */
  private async keepToken(result: ApiResult<TokenResponse>): Promise<ApiResult<User>> {
    if (!result.ok) return result;
    const base = this.baseUrl;
    if (!base || !this.store.load(base) || !result.data?.user) {
      return { ok: false, error: { kind: "server", message: "El servidor no ha abierto la sesión. Vuelve a intentarlo." } };
    }
    return { ok: true, data: result.data.user };
  }

  /** Reto firmado del primer paso cuando la cuenta tiene MFA. Solo vive aquí (nunca llega a la interfaz) y caduca en el servidor. */
  private mfaChallenge: string | null = null;

  login(email: unknown, password: unknown): Promise<ApiResult<User | MfaPending>> {
    return this.guard<User | MfaPending>(async () => {
      const body = { email: str(email, 254, { required: true }), password: str(password, 128, { trim: false, required: true }) };
      this.mfaChallenge = null;
      const r = await this.call<TokenResponse & { mfa_required?: boolean; challenge?: string }>(
        { method: "POST", path: "/api/v1/auth/login/", body },
        "rotate",
      );
      if (r.ok && r.data.mfa_required === true) {
        if (typeof r.data.challenge !== "string") return { ok: false, error: { kind: "server", message: "Respuesta inesperada del servidor." } };
        this.mfaChallenge = r.data.challenge;
        return { ok: true, data: { mfaRequired: true } };
      }
      return this.keepToken(r);
    });
  }

  loginMfa(code: unknown): Promise<ApiResult<User>> {
    return this.guard(async () => {
      if (!this.mfaChallenge) {
        return { ok: false, error: { kind: "invalid_input", message: "La verificación ha caducado. Vuelve a escribir tu correo y tu contraseña." } };
      }
      const body = { challenge: this.mfaChallenge, code: str(code, 20, { required: true }) };
      const kept = await this.keepToken(await this.call<TokenResponse>({ method: "POST", path: "/api/v1/auth/login/mfa/", body }, "rotate"));
      if (kept.ok) this.mfaChallenge = null;
      return kept;
    });
  }

  getMfa(): Promise<ApiResult<MfaStatus>> {
    return this.guard(() => this.call<MfaStatus>({ method: "GET", path: "/api/v1/auth/mfa/" }));
  }

  mfaSetup(currentPassword: unknown): Promise<ApiResult<MfaSetup>> {
    return this.guard(async () => {
      const body = { current_password: str(currentPassword, 128, { trim: false, required: true }) };
      const r = await this.call<MfaSetup>({ method: "POST", path: "/api/v1/auth/mfa/setup/", body });
      if (!r.ok) return r;
      const qr = Array.isArray(r.data.qr) ? r.data.qr.filter((row) => typeof row === "string" && /^[01]+$/.test(row)) : [];
      return { ok: true, data: { secret: String(r.data.secret), otpauth_uri: String(r.data.otpauth_uri), qr } };
    });
  }

  mfaConfirm(code: unknown): Promise<ApiResult<{ codes: string[]; sessionsClosed: number }>> {
    return this.guard(async () => {
      const body = { code: str(code, 20, { required: true }) };
      const r = await this.call<{ backup_codes: string[]; sessions_closed?: number }>({ method: "POST", path: "/api/v1/auth/mfa/confirm/", body });
      return r.ok ? { ok: true, data: { codes: r.data.backup_codes, sessionsClosed: Number(r.data.sessions_closed ?? 0) } } : r;
    });
  }

  cancelMfa(): Promise<ApiResult<null>> {
    this.mfaChallenge = null;
    return Promise.resolve({ ok: true, data: null });
  }

  /** Recuperación asistida desde el segundo paso: el reto (guardado aquí) demuestra la contraseña. No da acceso. */
  requestMfaRecovery(): Promise<ApiResult<{ availableAt: string; created: boolean }>> {
    return this.guard(async () => {
      if (!this.mfaChallenge) {
        return { ok: false, error: { kind: "invalid_input", message: "La verificación ha caducado. Vuelve a escribir tu correo y tu contraseña." } };
      }
      const body = { challenge: this.mfaChallenge };
      const r = await this.call<{ available_at: string; created: boolean }>({ method: "POST", path: "/api/v1/auth/login/mfa/recovery/", body }, false);
      return r.ok ? { ok: true, data: { availableAt: String(r.data.available_at), created: Boolean(r.data.created) } } : r;
    });
  }

  cancelMfaRecovery(): Promise<ApiResult<null>> {
    return this.guard(async () => {
      const r = await this.call<null>({ method: "POST", path: "/api/v1/auth/mfa/recovery/cancel/", body: {} });
      return r.ok ? { ok: true, data: null } : r;
    });
  }

  listMfaRecoveries(): Promise<ApiResult<MfaRecoveryItem[]>> {
    return this.guard(() => this.call<MfaRecoveryItem[]>({ method: "GET", path: "/api/v1/auth/mfa/recovery/requests/" }));
  }

  decideMfaRecovery(id: unknown, approve: unknown, evidence: unknown): Promise<ApiResult<{ state: string }>> {
    return this.guard(async () => {
      const pk = Number(id);
      if (!Number.isInteger(pk) || pk <= 0) throw new InvalidInput("Solicitud no válida.");
      const action = approve === true ? "approve" : "reject";
      const body = { evidence: str(evidence, 2000, { required: true }) };
      return this.call<{ state: string }>({ method: "POST", path: `/api/v1/auth/mfa/recovery/requests/${pk}/${action}/`, body });
    });
  }

  mfaDisable(currentPassword: unknown, code: unknown): Promise<ApiResult<null>> {
    return this.guard(async () => {
      const body = { current_password: str(currentPassword, 128, { trim: false, required: true }), code: str(code, 20, { required: true }) };
      const r = await this.call<null>({ method: "POST", path: "/api/v1/auth/mfa/disable/", body });
      return r.ok ? { ok: true, data: null } : r;
    });
  }

  mfaNewBackupCodes(currentPassword: unknown, code: unknown): Promise<ApiResult<string[]>> {
    return this.guard(async () => {
      const body = { current_password: str(currentPassword, 128, { trim: false, required: true }), code: str(code, 20, { required: true }) };
      const r = await this.call<{ backup_codes: string[] }>({ method: "POST", path: "/api/v1/auth/mfa/backup-codes/", body });
      return r.ok ? { ok: true, data: r.data.backup_codes } : r;
    });
  }

  /** Crea la cuenta y entra. El código de recuperación llega una sola vez y se devuelve a la interfaz para mostrarlo. */
  register(email: unknown, displayName: unknown, password: unknown): Promise<ApiResult<{ user: User; recoveryCode: string }>> {
    return this.guard(async () => {
      const body = {
        email: str(email, 254),
        display_name: str(displayName, 80),
        password: str(password, 128, { trim: false }),
      };
      const raw = await this.call<TokenResponse & { recovery_code?: string }>({ method: "POST", path: "/api/v1/auth/register/", body }, "rotate");
      const kept = await this.keepToken(raw);
      if (!kept.ok) return kept;
      return { ok: true, data: { user: kept.data, recoveryCode: raw.ok && typeof raw.data.recovery_code === "string" ? raw.data.recovery_code : "" } };
    });
  }

  /** Versión sin correo: contraseña nueva con el código de recuperación. El servidor cierra todas las sesiones. */
  recoverWithCode(email: unknown, code: unknown, newPassword: unknown): Promise<ApiResult<{ detail: string; recoveryCode: string }>> {
    return this.guard(async () => {
      const body = {
        email: str(email, 254, { required: true }),
        recovery_code: str(code, 60, { required: true }),
        new_password: str(newPassword, 128, { trim: false, required: true }),
      };
      const r = await this.call<{ detail: string; recovery_code: string }>({ method: "POST", path: "/api/v1/auth/recover/", body }, false);
      if (!r.ok) return r;
      this.store.clear();
      return { ok: true, data: { detail: r.data.detail, recoveryCode: r.data.recovery_code } };
    });
  }

  /** Desbloqueo: comprueba la contraseña en el servidor sin crear otra sesión. */
  verifyPassword(password: unknown): Promise<ApiResult<null>> {
    return this.guard(async () => {
      const body = { password: str(password, 128, { trim: false, required: true }) };
      const r = await this.call<null>({ method: "POST", path: "/api/v1/auth/verify-password/", body });
      return r.ok ? { ok: true, data: null } : r;
    });
  }

  newRecoveryCode(currentPassword: unknown): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const body = { current_password: str(currentPassword, 128, { trim: false, required: true }) };
      const r = await this.call<{ recovery_code: string }>({ method: "POST", path: "/api/v1/auth/recovery-code/", body });
      return r.ok ? { ok: true, data: r.data.recovery_code } : r;
    });
  }

  /** Revoca el token en el servidor y lo borra del equipo. Si el servidor no responde, se borra igualmente. */
  logout(): Promise<ApiResult<null>> {
    return this.guard(async () => {
      const result = await this.call<null>({ method: "POST", path: "/api/v1/auth/logout/" });
      this.store.clear();
      this.mfaChallenge = null;
      if (!result.ok && result.error.kind !== "unauthorized") {
        return {
          ok: false,
          error: {
            kind: result.error.kind,
            message:
              "Se ha cerrado la sesión en este equipo, pero el servidor no ha respondido para anularla. " +
              "Caducará sola en unas horas, o puedes cerrar todas las sesiones al volver a entrar.",
          },
        };
      }
      return { ok: true, data: null };
    });
  }

  getAccount(): Promise<ApiResult<AccountInfo>> {
    return this.guard(() => this.call<AccountInfo>({ method: "GET", path: "/api/v1/auth/me/" }));
  }

  updateDisplayName(name: unknown): Promise<ApiResult<AccountInfo>> {
    return this.guard(() =>
      this.call<AccountInfo>({ method: "PATCH", path: "/api/v1/auth/me/", body: { display_name: str(name, 80, { required: true }) } }),
    );
  }

  /** Cambia la contraseña. El servidor mantiene esta sesión y cierra las demás. */
  changePassword(current: unknown, next: unknown): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const body = {
        current_password: str(current, 128, { trim: false, required: true }),
        new_password: str(next, 128, { trim: false, required: true }),
      };
      const r = await this.call<{ detail: string }>({ method: "POST", path: "/api/v1/auth/password/", body });
      return r.ok ? { ok: true, data: r.data.detail } : r;
    });
  }

  /** Pide un código para verificar el correo. El código solo llega por correo (demo: buzón de desarrollo). */
  requestEmailVerification(): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const r = await this.call<{ detail: string }>({ method: "POST", path: "/api/v1/auth/email/verification/" });
      return r.ok ? { ok: true, data: r.data.detail } : r;
    });
  }

  /** Confirma el código de verificación del correo. */
  confirmEmailVerification(code: unknown): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const body = { code: str(code, 20, { required: true }) };
      const r = await this.call<{ detail: string }>({ method: "POST", path: "/api/v1/auth/email/verification/confirm/", body });
      return r.ok ? { ok: true, data: r.data.detail } : r;
    });
  }

  /** Cierra todas las sesiones de la cuenta (también esta) y borra el token de este equipo. */
  logoutAll(): Promise<ApiResult<null>> {
    return this.guard(async () => {
      const result = await this.call<null>({ method: "POST", path: "/api/v1/auth/logout-all/" });
      if (result.ok || result.error.kind === "unauthorized") {
        this.store.clear();
        return { ok: true, data: null };
      }
      return result; // sin respuesta del servidor: la sesión sigue abierta y se dice
    });
  }

  /** Avisos de INCIBE. El filtro solo admite los dos canales conocidos. */
  listAlerts(source: unknown): Promise<ApiResult<{ sources: AlertSource[]; alerts: SecurityAlert[] }>> {
    return this.guard(() => {
      const query = source === "ciudadania" || source === "cert" ? `?source=${source}` : "";
      return this.call({ method: "GET", path: `/api/v1/alerts/${query}` });
    });
  }

  syncAlerts(): Promise<ApiResult<{ sources: AlertSource[] }>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/alerts/sync/" }));
  }

  getGuidance(): Promise<ApiResult<GuidanceContent>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/guidance/" }));
  }

  listGuidanceTasks(): Promise<ApiResult<GuidanceTask[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/guidance/tasks/" }));
  }

  /** El tema es un identificador del contenido (letras minúsculas y guiones bajos); el servidor comprueba que existe. */
  addGuidanceTask(topic: unknown): Promise<ApiResult<GuidanceTask>> {
    return this.guard(() => {
      const t = str(topic, 40, { required: true });
      if (!/^[a-z_]+$/.test(t)) throw new InvalidInput("Trámite no válido.");
      return this.call({ method: "POST", path: "/api/v1/guidance/tasks/", body: { topic: t } });
    });
  }

  setGuidanceTaskStatus(id: unknown, status: unknown): Promise<ApiResult<GuidanceTask>> {
    return this.guard(() => {
      if (status !== "pendiente" && status !== "en_curso" && status !== "hecho") throw new InvalidInput("Estado no válido.");
      return this.call({ method: "PATCH", path: `/api/v1/guidance/tasks/${positiveId(id)}/`, body: { status } });
    });
  }

  deleteGuidanceTask(id: unknown): Promise<ApiResult<null>> {
    return this.guard(() => this.call({ method: "DELETE", path: `/api/v1/guidance/tasks/${positiveId(id)}/` }));
  }

  requestPasswordReset(email: unknown): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const r = await this.call<{ detail: string }>(
        { method: "POST", path: "/api/v1/auth/password-reset/", body: { email: str(email, 254) } },
        false,
      );
      return r.ok ? { ok: true, data: r.data.detail } : r;
    });
  }

  confirmPasswordReset(code: unknown, newPassword: unknown): Promise<ApiResult<string>> {
    return this.guard(async () => {
      const body = { code: str(code, 200), new_password: str(newPassword, 128, { trim: false }) };
      const r = await this.call<{ detail: string }>({ method: "POST", path: "/api/v1/auth/password-reset/confirm/", body }, false);
      if (r.ok) this.store.clear(); // el servidor ha cerrado todas las sesiones
      return r.ok ? { ok: true, data: r.data.detail } : r;
    });
  }

  listInventory(query: unknown): Promise<ApiResult<InventoryItem[]>> {
    return this.guard(async () => {
      const r = await this.call<InventoryItem[]>({ method: "GET", path: `/api/v1/inventory/${inventoryQuery(query as InventoryQuery)}` });
      return r.ok ? { ok: true, data: searchInventory(r.data, searchText(query)) } : r;
    });
  }

  createInventory(input: unknown): Promise<ApiResult<InventoryItem>> {
    return this.guard(() =>
      this.call({ method: "POST", path: "/api/v1/inventory/", body: inventoryChanges(input, { partial: false }) as InventoryInput }),
    );
  }

  updateInventory(id: unknown, changes: unknown): Promise<ApiResult<InventoryItem>> {
    return this.guard(() =>
      this.call({ method: "PATCH", path: `/api/v1/inventory/${positiveId(id)}/`, body: inventoryChanges(changes, { partial: true }) }),
    );
  }

  deleteInventory(id: unknown): Promise<ApiResult<null>> {
    return this.guard(() => this.call({ method: "DELETE", path: `/api/v1/inventory/${positiveId(id)}/` }));
  }

  listActivity(): Promise<ApiResult<ActivityEvent[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/activity/events/" }));
  }

  // ---- Personas de confianza (titular)
  listPeople(): Promise<ApiResult<TrustedPerson[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/people/" }));
  }

  createPerson(input: unknown): Promise<ApiResult<TrustedPerson>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/people/", body: personChanges(input, { partial: false }) }));
  }

  updatePerson(id: unknown, changes: unknown): Promise<ApiResult<TrustedPerson>> {
    return this.guard(() =>
      this.call({ method: "PATCH", path: `/api/v1/people/${positiveId(id)}/`, body: personChanges(changes, { partial: true }) }),
    );
  }

  deletePerson(id: unknown): Promise<ApiResult<null>> {
    return this.guard(() => this.call({ method: "DELETE", path: `/api/v1/people/${positiveId(id)}/` }));
  }

  invitePerson(id: unknown): Promise<ApiResult<TrustedPerson>> {
    return this.guard(() => this.call({ method: "POST", path: `/api/v1/people/${positiveId(id)}/invite/` }));
  }

  revokePerson(id: unknown): Promise<ApiResult<TrustedPerson>> {
    return this.guard(() => this.call({ method: "POST", path: `/api/v1/people/${positiveId(id)}/revoke/` }));
  }

  // ---- Invitaciones recibidas (persona invitada)
  lookupInvitation(code: unknown): Promise<ApiResult<InvitationPreview>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/invitations/lookup/", body: { code: invitationCode(code) } }));
  }

  acceptInvitation(code: unknown): Promise<ApiResult<InvitationPreview>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/invitations/accept/", body: { code: invitationCode(code) } }));
  }

  declineInvitation(code: unknown): Promise<ApiResult<InvitationPreview>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/invitations/decline/", body: { code: invitationCode(code) } }));
  }

  listTrustedBy(): Promise<ApiResult<TrustedByEntry[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/invitations/trusted-by/" }));
  }

  // ---- Comprobaciones de actividad (titular)
  getContinuity(): Promise<ApiResult<Continuity>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/continuity/" }));
  }

  confirmActivity(): Promise<ApiResult<Continuity>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/continuity/confirm/" }));
  }

  setCheckinInterval(days: unknown): Promise<ApiResult<Continuity>> {
    return this.guard(async () => {
      if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 365) throw new InvalidInput("Plazo no válido.");
      return this.call({ method: "PATCH", path: "/api/v1/continuity/", body: { interval_days: days } });
    });
  }

  // ---- Revisión (cuentas de revisión)
  listReviewCases(): Promise<ApiResult<ReviewCase[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/review/cases/" }));
  }

  takeCase(id: unknown): Promise<ApiResult<ReviewCase>> {
    return this.guard(() => this.call({ method: "POST", path: `/api/v1/review/cases/${positiveId(id)}/take/` }));
  }

  approveCase(id: unknown, evidence: unknown): Promise<ApiResult<ReviewCase>> {
    return this.guard(() =>
      this.call({ method: "POST", path: `/api/v1/review/cases/${positiveId(id)}/approve/`, body: { evidence: str(evidence, 2000, { required: true }) } }),
    );
  }

  rejectCase(id: unknown): Promise<ApiResult<ReviewCase>> {
    return this.guard(() => this.call({ method: "POST", path: `/api/v1/review/cases/${positiveId(id)}/reject/` }));
  }

  // ---- Paquetes recibidos (destinatario)
  listReceived(): Promise<ApiResult<ReceivedSummary[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/received/" }));
  }

  unlockReceived(id: unknown, code: unknown): Promise<ApiResult<ReceivedSummary>> {
    return this.guard(() =>
      this.call({ method: "POST", path: `/api/v1/received/${positiveId(id)}/unlock/`, body: { code: invitationCode(code) } }),
    );
  }

  getReceived(id: unknown): Promise<ApiResult<ReceivedDetail>> {
    return this.guard(() => this.call({ method: "GET", path: `/api/v1/received/${positiveId(id)}/` }));
  }

  downloadReceivedDocument(grantId: unknown, documentId: unknown): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(async () => {
      const g = positiveId(grantId);
      const d = positiveId(documentId);
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede guardar archivos en este equipo." } };
      const detail = await this.call<ReceivedDetail>({ method: "GET", path: `/api/v1/received/${g}/` });
      if (!detail.ok) return detail;
      const doc = detail.data.documents.find((x) => x.id === d);
      if (!doc) return { ok: false, error: { kind: "not_found", message: "Ese documento no está en el paquete." } };
      const download = this.io.download ?? apiDownload;
      const bytes = await this.withToken<Buffer>((base, token) => download(base, `/api/v1/received/${g}/documents/${d}/download/`, token));
      if (!bytes.ok) return bytes;
      const saved = await files.saveFile(`${doc.title}.${doc.kind_label.toLowerCase()}`, bytes.data);
      return { ok: true, data: { saved } };
    });
  }

  revealSecret(grantId: unknown): Promise<ApiResult<{ label: string; text: string }>> {
    return this.guard(() => this.call({ method: "POST", path: `/api/v1/received/${positiveId(grantId)}/secret/reveal/` }));
  }

  saveTextFile(suggestedName: unknown, text: unknown): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(async () => {
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede guardar archivos en este equipo." } };
      const name = str(suggestedName, 80, { required: true }).replace(/[^\p{L}\p{N} ._-]/gu, "_");
      const saved = await files.saveFile(`${name}.txt`, Buffer.from(str(text, 2000, { trim: false }), "utf8"));
      return { ok: true, data: { saved } };
    });
  }

  previewPerson(personId: unknown): Promise<ApiResult<Projection>> {
    return this.guard(() => this.call({ method: "GET", path: `/api/v1/people/${positiveId(personId)}/preview/` }));
  }

  getReadiness(): Promise<ApiResult<{ review_days: number; issues: ReadinessIssue[] }>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/readiness/" }));
  }

  private saveDownload(path: string, name: string): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(async () => {
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede guardar archivos en este equipo." } };
      const download = this.io.download ?? apiDownload;
      const bytes = await this.withToken<Buffer>((base, token) => download(base, path, token));
      if (!bytes.ok) return bytes;
      return { ok: true, data: { saved: await files.saveFile(name, bytes.data) } };
    });
  }

  downloadGuide(): Promise<ApiResult<{ saved: boolean }>> {
    return this.saveDownload("/api/v1/guide/", "legado-digital-guia.html");
  }

  downloadReceivedGuide(grantId: unknown): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(() => this.saveDownload(`/api/v1/received/${positiveId(grantId)}/guide/`, "legado-digital-guia-paquete.html"));
  }

  exportData(): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(async () => {
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede guardar archivos en este equipo." } };
      const download = this.io.download ?? apiDownload;
      // Hasta 200 MB: varios documentos de 20 MB más los datos.
      const zip = await this.withToken<Buffer>((base, token) => download(base, "/api/v1/export/", token, { maxBytes: 200 * 1024 * 1024 }));
      if (!zip.ok) return zip;
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      const saved = await files.saveFile(`legado-digital-exportacion-${stamp}.zip`, zip.data);
      return { ok: true, data: { saved } };
    });
  }

  // ---- Modalidad del servicio (titular) y aseguradora
  getService(): Promise<ApiResult<ServiceInfo>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/service/" }));
  }

  simulatePayment(): Promise<ApiResult<ServiceInfo>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/service/simulate-payment/" }));
  }

  activatePolicy(code: unknown): Promise<ApiResult<ServiceInfo>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/service/activate-policy/", body: { code: invitationCode(code) } }));
  }

  listPolicies(): Promise<ApiResult<{ organization: string; policies: PolicyInfo[] }>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/insurer/policies/" }));
  }

  createPolicy(reference: unknown): Promise<ApiResult<PolicyInfo>> {
    return this.guard(async () => {
      const ref = str(reference, 40, { required: true });
      if (!/^[A-Za-z0-9-]{3,40}$/.test(ref)) throw new InvalidInput("Solo letras, números y guiones (3 a 40).");
      return this.call({ method: "POST", path: "/api/v1/insurer/policies/", body: { reference: ref } });
    });
  }

  // ---- Paquetes por destinatario
  listPackages(): Promise<ApiResult<Package[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/packages/" }));
  }

  getPackage(id: unknown): Promise<ApiResult<Package>> {
    return this.guard(() => this.call({ method: "GET", path: `/api/v1/packages/${positiveId(id)}/` }));
  }

  createPackage(input: unknown): Promise<ApiResult<Package>> {
    return this.guard(() => this.call({ method: "POST", path: "/api/v1/packages/", body: packageChanges(input, { partial: false }) }));
  }

  updatePackage(id: unknown, changes: unknown): Promise<ApiResult<Package>> {
    return this.guard(() =>
      this.call({ method: "PATCH", path: `/api/v1/packages/${positiveId(id)}/`, body: packageChanges(changes, { partial: true }) }),
    );
  }

  deletePackage(id: unknown): Promise<ApiResult<null>> {
    return this.guard(() => this.call({ method: "DELETE", path: `/api/v1/packages/${positiveId(id)}/` }));
  }

  // ---- Documentos (el renderer nunca recibe ni envía los bytes)
  listDocuments(): Promise<ApiResult<DocumentItem[]>> {
    return this.guard(() => this.call({ method: "GET", path: "/api/v1/documents/" }));
  }

  uploadDocument(meta: unknown): Promise<ApiResult<DocumentItem | null>> {
    return this.guard<DocumentItem | null>(async () => {
      const m = documentMeta(meta, { partial: true });
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede abrir archivos en este equipo." } };
      // Sesión comprobada antes de abrir el selector: no se elige un archivo para luego no poder subirlo.
      if (!this.baseUrl || !this.store.load(this.baseUrl)) {
        return { ok: false, error: { kind: "unauthorized", message: "Inicia sesión para continuar." } };
      }
      const picked = await files.pickFile(DOCUMENT_MAX_BYTES);
      if (picked === null) return { ok: true, data: null };
      if (picked === "too_large") {
        return { ok: false, error: { kind: "validation", message: "El archivo supera el tamaño máximo de 20 MB.", fields: { file: ["El archivo supera el tamaño máximo de 20 MB."] } } };
      }
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(picked.data)]), picked.name);
      if (m.title) form.append("title", m.title);
      if (m.description) form.append("description", m.description);
      const upload = this.io.upload ?? apiUpload;
      return this.withToken<DocumentItem>((base, token) => upload(base, "/api/v1/documents/", token, form));
    });
  }

  updateDocument(id: unknown, meta: unknown): Promise<ApiResult<DocumentItem>> {
    return this.guard(() =>
      this.call({ method: "PATCH", path: `/api/v1/documents/${positiveId(id)}/`, body: documentMeta(meta, { partial: true }) }),
    );
  }

  deleteDocument(id: unknown): Promise<ApiResult<null>> {
    return this.guard(() => this.call({ method: "DELETE", path: `/api/v1/documents/${positiveId(id)}/` }));
  }

  downloadDocument(id: unknown): Promise<ApiResult<{ saved: boolean }>> {
    return this.guard(async () => {
      const pk = positiveId(id);
      const files = this.io.files;
      if (!files) return { ok: false, error: { kind: "server", message: "La app no puede guardar archivos en este equipo." } };
      const info = await this.call<DocumentItem>({ method: "GET", path: `/api/v1/documents/${pk}/` });
      if (!info.ok) return info;
      const download = this.io.download ?? apiDownload;
      const bytes = await this.withToken<Buffer>((base, token) => download(base, `/api/v1/documents/${pk}/download/`, token));
      if (!bytes.ok) return bytes;
      const saved = await files.saveFile(info.data.original_name, bytes.data);
      return { ok: true, data: { saved } };
    });
  }
}
