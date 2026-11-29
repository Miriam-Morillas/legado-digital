/** Resultado de comprobar el backend. Lo produce el proceso principal y lo muestra el renderer. */
export type BackendStatus =
  | {
      kind: "ok";
      url: string;
      apiVersion: number;
      demoMode: boolean;
      /** «demo» (datos ficticios) o «real» (cuentas de verdad, sin correo). */
      mode: "demo" | "real";
    }
  | {
      kind: "invalid_config" | "unreachable" | "timeout" | "degraded" | "incompatible" | "http_error";
      url: string;
      message: string;
      httpStatus?: number;
      /** La app acaba de arrancar el servidor local y está esperando a que responda. */
      starting?: boolean;
    };

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  /** Segundos sin usar la app hasta que se bloquea (10 minutos; en desarrollo se puede acortar para las pruebas). */
  lockAfterSeconds: number;
}

export type Role = "titular" | "revisor" | "aseguradora";

/** Asistente «Necesito orientación» (E01): contenido preparado y revisado, sin IA. */
export interface GuidanceLink {
  label: string;
  url: string;
}
export interface GuidanceTopic {
  title: string;
  next_step: string;
  purpose: string;
  needs: string[];
  where: GuidanceLink[];
  deadline: string | null;
  source: { name: string; url: string } | null;
}
export interface GuidanceContent {
  version: string;
  checked_at: string;
  scope: string;
  disclaimer: string;
  start: string;
  nodes: Record<string, { question: string; options: { label: string; next: string }[] }>;
  plans: Record<string, { title: string; intro: string; topics: string[] }>;
  topics: Record<string, GuidanceTopic>;
}
export type GuidanceStatus = "pendiente" | "en_curso" | "hecho";
export interface GuidanceTask {
  id: number;
  topic: string;
  title: string;
  status: GuidanceStatus;
  status_label: string;
  updated_at: string;
}

/** Avisos públicos de INCIBE (E02). */
export interface AlertSource {
  id: "ciudadania" | "cert";
  label: string;
  url: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string;
  stale: boolean;
}

export interface SecurityAlert {
  id: number;
  source: AlertSource["id"];
  source_label: string;
  title: string;
  link: string;
  published_at: string;
  identifier: string;
  affected: string;
  summary: string;
  solution: string;
  relevance: { item_id: number; item_name: string; term: string }[];
}

/** «Mi cuenta»: la cuenta, la caducidad de esta sesión y cuántas sesiones hay abiertas. */
export interface AccountInfo {
  user: User;
  expiry: string;
  sessions: number;
  /** Verificación del correo (manual de login): fecha o null; la versión real no envía correos. */
  email_verified_at: string | null;
  email_verification_available: boolean;
}

export interface User {
  id: number;
  email: string;
  display_name: string;
  role: Role;
}

/**
 * Dónde se guarda la sesión. «secure»: cifrada con el almacén del sistema (DPAPI en Windows, llavero en Linux).
 * «memory_only»: no hay almacén seguro; la sesión se pierde al cerrar la app (no se guarda en texto plano).
 */
export type Persistence = "secure" | "memory_only";

export type AuthState =
  | { state: "signed_out"; persistence: Persistence }
  | { state: "signed_in"; user: User; persistence: Persistence }
  | { state: "unverified"; persistence: Persistence; message: string };

export type ApiErrorKind =
  | "network"
  | "timeout"
  | "validation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "throttled"
  | "conflict"
  | "server"
  | "invalid_input";

export interface ApiError {
  kind: ApiErrorKind;
  message: string;
  /** Errores por campo, tal como los devuelve la API (validación). */
  fields?: Record<string, string[]>;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/** Verificación en dos pasos (TOTP). */
export interface MfaPending {
  mfaRequired: true;
}
export interface MfaStatus {
  enabled: boolean;
  enabled_at: string | null;
  backup_codes_left: number;
  /** Recuperación asistida pendiente (la puede cancelar el titular). */
  recovery_request: { created_at: string; available_at: string } | null;
}
/** Lo que ve una persona revisora: datos mínimos de la solicitud. */
export interface MfaRecoveryItem {
  id: number;
  display_name: string;
  created_at: string;
  available_at: string;
  ready: boolean;
}
export interface MfaSetup {
  secret: string;
  otpauth_uri: string;
  /** Filas del código QR con «0» y «1»: la interfaz lo dibuja sin cargar imágenes. */
  qr: string[];
}

export const CATEGORIES = {
  redes_sociales: "Redes sociales",
  correo: "Correo electrónico",
  suscripciones: "Suscripciones",
  fotografias: "Fotografías y vídeos",
  documentos: "Documentos en línea",
  finanzas: "Banca y finanzas",
  otros: "Otros servicios",
} as const;
export type Category = keyof typeof CATEGORIES;

export const ACTIONS = {
  sin_decidir: "Sin decidir",
  conservar: "Conservar",
  solicitar_cierre: "Solicitar el cierre",
  mantener_sin_compartir: "Mantener sin compartir",
} as const;
export type PlannedAction = keyof typeof ACTIONS;

export interface InventoryInput {
  name: string;
  category: Category;
  service_url: string;
  instructions: string;
  action: PlannedAction;
  responsible: string;
  access_hint: string;
  last_reviewed_on: string | null;
}

export interface InventoryItem extends InventoryInput {
  id: number;
  category_label: string;
  action_label: string;
  created_at: string;
  updated_at: string;
}

export interface InventoryQuery {
  q?: string;
  category?: Category | "";
  action?: PlannedAction | "";
}

export type PersonStatus = "sin_invitar" | "invitada" | "aceptada" | "rechazada" | "revocada";

export interface PersonInput {
  name: string;
  email: string;
  relationship: string;
  can_receive: boolean;
}

export interface TrustedPerson extends PersonInput {
  /** Solo en la respuesta de «Enviar invitación»: el código para pasárselo a la persona. */
  invitation_code?: string;
  id: number;
  status: PersonStatus;
  status_label: string;
  has_account: boolean;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Lo único que ve la persona invitada antes de responder: nada del legado. */
export interface InvitationPreview {
  owner_name: string;
  relationship: string;
  can_receive: boolean;
  expires_at: string;
  status?: PersonStatus;
}

export interface TrustedByEntry {
  id: number;
  owner_name: string;
  relationship: string;
  can_receive: boolean;
  accepted_at: string | null;
}

export interface DocumentMeta {
  title: string;
  description: string;
}

export interface DocumentItem extends DocumentMeta {
  id: number;
  original_name: string;
  kind: "pdf" | "png" | "jpg" | "txt";
  kind_label: string;
  size: number;
  created_at: string;
  updated_at: string;
}

export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;

export interface PackageInput {
  title: string;
  recipient: number | null;
  message: string;
  documents: number[];
  inventory_items: number[];
  /** Nota de un solo uso (opcional). Se escribe, pero no se vuelve a leer. */
  secret_label?: string;
  secret_note?: string;
  remove_secret?: boolean;
}

export interface PackageItemDoc {
  id: number;
  title: string;
  kind_label: string;
}

export interface PackageItemInventory {
  id: number;
  name: string;
  category_label: string;
  action_label: string;
}

export interface Package {
  id: number;
  title: string;
  recipient: { id: number; name: string; status: PersonStatus; status_label: string; can_receive: boolean } | null;
  has_message: boolean;
  secret: { label: string } | null;
  /** Solo en el detalle: el mensaje descifrado para su titular. */
  message?: string;
  documents: PackageItemDoc[];
  inventory_items: PackageItemInventory[];
  created_at: string;
  updated_at: string;
}

export interface CaseInfo {
  id: number;
  state: string;
  state_label: string;
  opened_at: string;
  state_changed_at: string;
  notices: { kind: string; seq: number; created_at: string }[];
  approved: boolean;
}

export interface Continuity {
  now: string;
  demo_clock: boolean;
  interval_days: number;
  last_confirmed_at: string;
  next_check_at: string;
  open_case: CaseInfo | null;
  history: CaseInfo[];
  cancelled_case?: number | null;
}

export interface ReviewCase {
  id: number;
  owner_name: string;
  state: string;
  state_label: string;
  opened_at: string;
  notices_sent: number;
  last_confirmed_at: string | null;
  mine: boolean;
  evidence: string;
}

export interface ReceivedSummary {
  id: number;
  title: string;
  owner_name: string;
  delivered_at: string;
  unlocked: boolean;
}

export interface ReceivedSecret {
  label: string;
  state: "disponible" | "vista" | "caducada";
  expires_at: string | null;
}

export interface ReceivedDetail extends ReceivedSummary {
  message: string;
  secret: ReceivedSecret | null;
  documents: { id: number; title: string; kind_label: string }[];
  instructions: { name: string; category_label: string; action_label: string; instructions: string }[];
}

export interface ServiceInfo {
  modality: "particular" | "aseguradora";
  modality_label: string;
  status: "prueba" | "activo" | "pago_pendiente";
  status_label: string;
  organization: string | null;
  reference: string | null;
  activated_at: string | null;
  paid_until: string | null;
  simulated: boolean;
}

export interface PolicyInfo {
  id: number;
  reference: string;
  created_at: string;
  activated: boolean;
  status: string;
  status_label: string;
  activated_at: string | null;
  /** Solo al crearla: el código que la aseguradora da a su cliente. */
  activation_code?: string;
}

export interface Projection {
  person: { id: number; name: string; status: PersonStatus; status_label: string };
  would_receive_now: boolean;
  reason: string | null;
  packages: {
    title: string;
    message: string;
    secret_label: string | null;
    documents: { id: number; title: string; kind_label: string }[];
    instructions: { name: string; action_label: string; instructions: string }[];
  }[];
}

export interface ReadinessIssue {
  rule: "elemento_incompleto" | "revision_antigua" | "paquete_sin_destinatario" | "destinatario_sin_aceptar";
  target: { type: "inventory" | "package"; id: number; name: string };
  message: string;
  action: string;
}

export interface ActivityEvent {
  id: number;
  action: string;
  label: string;
  created_at: string;
}

/** Interfaz que el preload expone en `window.legado`. Debe coincidir con src/preload/preload.ts. */
export interface LegadoBridge {
  checkBackend(): Promise<BackendStatus>;
  appInfo(): Promise<AppInfo>;
  authState(): Promise<AuthState>;
  /** Si la cuenta tiene verificación en dos pasos, devuelve { mfaRequired: true } y se sigue con loginMfa. */
  login(email: string, password: string): Promise<ApiResult<User | MfaPending>>;
  /** Segundo paso: código de la app de autenticación o de respaldo. El reto firmado se queda en el proceso principal. */
  loginMfa(code: string): Promise<ApiResult<User>>;
  getMfa(): Promise<ApiResult<MfaStatus>>;
  mfaSetup(currentPassword: string): Promise<ApiResult<MfaSetup>>;
  mfaConfirm(code: string): Promise<ApiResult<{ codes: string[]; sessionsClosed: number }>>;
  /** Vacía el reto del primer paso (al volver atrás). */
  cancelMfa(): Promise<ApiResult<null>>;
  /** Recuperación asistida: se pide desde el segundo paso (usa el reto guardado); se cancela con sesión abierta. */
  requestMfaRecovery(): Promise<ApiResult<{ availableAt: string; created: boolean }>>;
  cancelMfaRecovery(): Promise<ApiResult<null>>;
  listMfaRecoveries(): Promise<ApiResult<MfaRecoveryItem[]>>;
  decideMfaRecovery(id: number, approve: boolean, evidence: string): Promise<ApiResult<{ state: string }>>;
  mfaDisable(currentPassword: string, code: string): Promise<ApiResult<null>>;
  mfaNewBackupCodes(currentPassword: string, code: string): Promise<ApiResult<string[]>>;
  register(email: string, displayName: string, password: string): Promise<ApiResult<{ user: User; recoveryCode: string }>>;
  recoverWithCode(email: string, code: string, newPassword: string): Promise<ApiResult<{ detail: string; recoveryCode: string }>>;
  newRecoveryCode(currentPassword: string): Promise<ApiResult<string>>;
  verifyPassword(password: string): Promise<ApiResult<null>>;
  /** Cuántas veces se ha bloqueado Windows o suspendido el equipo desde que se abrió la app (si sube, la app se bloquea). */
  systemLockCount(): Promise<number>;
  logout(): Promise<ApiResult<null>>;
  getAccount(): Promise<ApiResult<AccountInfo>>;
  updateDisplayName(name: string): Promise<ApiResult<AccountInfo>>;
  changePassword(current: string, next: string): Promise<ApiResult<string>>;
  logoutAll(): Promise<ApiResult<null>>;
  requestEmailVerification(): Promise<ApiResult<string>>;
  confirmEmailVerification(code: string): Promise<ApiResult<string>>;
  listAlerts(source?: string): Promise<ApiResult<{ sources: AlertSource[]; alerts: SecurityAlert[] }>>;
  syncAlerts(): Promise<ApiResult<{ sources: AlertSource[] }>>;
  getGuidance(): Promise<ApiResult<GuidanceContent>>;
  listGuidanceTasks(): Promise<ApiResult<GuidanceTask[]>>;
  addGuidanceTask(topic: string): Promise<ApiResult<GuidanceTask>>;
  setGuidanceTaskStatus(id: number, status: GuidanceStatus): Promise<ApiResult<GuidanceTask>>;
  deleteGuidanceTask(id: number): Promise<ApiResult<null>>;
  requestPasswordReset(email: string): Promise<ApiResult<string>>;
  confirmPasswordReset(code: string, newPassword: string): Promise<ApiResult<string>>;
  listInventory(query: InventoryQuery): Promise<ApiResult<InventoryItem[]>>;
  createInventory(input: InventoryInput): Promise<ApiResult<InventoryItem>>;
  updateInventory(id: number, changes: Partial<InventoryInput>): Promise<ApiResult<InventoryItem>>;
  deleteInventory(id: number): Promise<ApiResult<null>>;
  listActivity(): Promise<ApiResult<ActivityEvent[]>>;
  listPeople(): Promise<ApiResult<TrustedPerson[]>>;
  createPerson(input: PersonInput): Promise<ApiResult<TrustedPerson>>;
  updatePerson(id: number, changes: Partial<PersonInput>): Promise<ApiResult<TrustedPerson>>;
  deletePerson(id: number): Promise<ApiResult<null>>;
  invitePerson(id: number): Promise<ApiResult<TrustedPerson>>;
  revokePerson(id: number): Promise<ApiResult<TrustedPerson>>;
  lookupInvitation(code: string): Promise<ApiResult<InvitationPreview>>;
  acceptInvitation(code: string): Promise<ApiResult<InvitationPreview>>;
  declineInvitation(code: string): Promise<ApiResult<InvitationPreview>>;
  listTrustedBy(): Promise<ApiResult<TrustedByEntry[]>>;
  listDocuments(): Promise<ApiResult<DocumentItem[]>>;
  /** Abre el selector de archivos del sistema y sube el elegido. data = null si se cancela. */
  uploadDocument(meta: DocumentMeta): Promise<ApiResult<DocumentItem | null>>;
  updateDocument(id: number, meta: Partial<DocumentMeta>): Promise<ApiResult<DocumentItem>>;
  deleteDocument(id: number): Promise<ApiResult<null>>;
  /** Descarga y abre «Guardar como». data.saved = false si se cancela. */
  downloadDocument(id: number): Promise<ApiResult<{ saved: boolean }>>;
  listPackages(): Promise<ApiResult<Package[]>>;
  getPackage(id: number): Promise<ApiResult<Package>>;
  createPackage(input: PackageInput): Promise<ApiResult<Package>>;
  updatePackage(id: number, changes: Partial<PackageInput>): Promise<ApiResult<Package>>;
  deletePackage(id: number): Promise<ApiResult<null>>;
  getContinuity(): Promise<ApiResult<Continuity>>;
  confirmActivity(): Promise<ApiResult<Continuity>>;
  setCheckinInterval(days: number): Promise<ApiResult<Continuity>>;
  listReviewCases(): Promise<ApiResult<ReviewCase[]>>;
  takeCase(id: number): Promise<ApiResult<ReviewCase>>;
  approveCase(id: number, evidence: string): Promise<ApiResult<ReviewCase>>;
  rejectCase(id: number): Promise<ApiResult<ReviewCase>>;
  listReceived(): Promise<ApiResult<ReceivedSummary[]>>;
  unlockReceived(id: number, code: string): Promise<ApiResult<ReceivedSummary>>;
  getReceived(id: number): Promise<ApiResult<ReceivedDetail>>;
  downloadReceivedDocument(grantId: number, documentId: number): Promise<ApiResult<{ saved: boolean }>>;
  /** Muestra la nota de un solo uso; el servidor la borra en ese momento. */
  revealSecret(grantId: number): Promise<ApiResult<{ label: string; text: string }>>;
  /** Guarda un texto (la nota recién abierta) como .txt donde elija la persona. */
  saveTextFile(suggestedName: string, text: string): Promise<ApiResult<{ saved: boolean }>>;
  previewPerson(personId: number): Promise<ApiResult<Projection>>;
  getReadiness(): Promise<ApiResult<{ review_days: number; issues: ReadinessIssue[] }>>;
  /** Guía portable (HTML que se abre sin conexión): la del titular o la de un paquete recibido. */
  downloadGuide(): Promise<ApiResult<{ saved: boolean }>>;
  downloadReceivedGuide(grantId: number): Promise<ApiResult<{ saved: boolean }>>;
  /** Descarga el ZIP de tus datos y abre «Guardar como». */
  exportData(): Promise<ApiResult<{ saved: boolean }>>;
  getService(): Promise<ApiResult<ServiceInfo>>;
  simulatePayment(): Promise<ApiResult<ServiceInfo>>;
  activatePolicy(code: string): Promise<ApiResult<ServiceInfo>>;
  listPolicies(): Promise<ApiResult<{ organization: string; policies: PolicyInfo[] }>>;
  createPolicy(reference: string): Promise<ApiResult<PolicyInfo>>;
  /** Lista local de contraseñas comunes, en este equipo y sin conexión. */
  checkPasswordLocal(password: string): Promise<PasswordCheck>;
  /** Pwned Passwords por rango (k-anonimato), solo al pulsar el botón. No pasa por el servidor de Legado. */
  checkPasswordBreaches(password: string): Promise<PasswordCheck>;
}

/**
 * Resultado de revisar una contraseña (SECURITY §6 ter). Nunca contiene la contraseña ni su hash.
 * - common / not-common: lista local; pwned / not-found / unavailable: filtraciones conocidas.
 */
export type PasswordCheck = { checkedAt: string; source: string } & (
  | { kind: "common" }
  | { kind: "not-common" }
  | { kind: "pwned"; count: number }
  | { kind: "not-found" }
  | { kind: "unavailable" }
  | { kind: "invalid"; message: string }
);

export const IPC = {
  checkBackend: "legado:check-backend",
  appInfo: "legado:app-info",
  authState: "legado:auth-state",
  login: "legado:login",
  loginMfa: "legado:login-mfa",
  getMfa: "legado:mfa-get",
  mfaSetup: "legado:mfa-setup",
  mfaConfirm: "legado:mfa-confirm",
  mfaDisable: "legado:mfa-disable",
  mfaNewBackupCodes: "legado:mfa-backup-codes",
  cancelMfa: "legado:login-mfa-cancel",
  requestMfaRecovery: "legado:mfa-recovery-request",
  cancelMfaRecovery: "legado:mfa-recovery-cancel",
  listMfaRecoveries: "legado:mfa-recovery-list",
  decideMfaRecovery: "legado:mfa-recovery-decide",
  register: "legado:register",
  recoverWithCode: "legado:recover-with-code",
  newRecoveryCode: "legado:recovery-code-new",
  verifyPassword: "legado:verify-password",
  systemLockCount: "legado:system-lock-count",
  logout: "legado:logout",
  getAccount: "legado:account-get",
  updateDisplayName: "legado:account-name",
  changePassword: "legado:account-password",
  logoutAll: "legado:logout-all",
  requestEmailVerification: "legado:email-verification-request",
  confirmEmailVerification: "legado:email-verification-confirm",
  listAlerts: "legado:alerts-list",
  syncAlerts: "legado:alerts-sync",
  getGuidance: "legado:guidance-get",
  listGuidanceTasks: "legado:guidance-tasks",
  addGuidanceTask: "legado:guidance-task-add",
  setGuidanceTaskStatus: "legado:guidance-task-status",
  deleteGuidanceTask: "legado:guidance-task-delete",
  requestPasswordReset: "legado:password-reset-request",
  confirmPasswordReset: "legado:password-reset-confirm",
  listInventory: "legado:inventory-list",
  createInventory: "legado:inventory-create",
  updateInventory: "legado:inventory-update",
  deleteInventory: "legado:inventory-delete",
  listActivity: "legado:activity-list",
  listPeople: "legado:people-list",
  createPerson: "legado:people-create",
  updatePerson: "legado:people-update",
  deletePerson: "legado:people-delete",
  invitePerson: "legado:people-invite",
  revokePerson: "legado:people-revoke",
  lookupInvitation: "legado:invitation-lookup",
  acceptInvitation: "legado:invitation-accept",
  declineInvitation: "legado:invitation-decline",
  listTrustedBy: "legado:invitation-trusted-by",
  listDocuments: "legado:documents-list",
  uploadDocument: "legado:documents-upload",
  updateDocument: "legado:documents-update",
  deleteDocument: "legado:documents-delete",
  downloadDocument: "legado:documents-download",
  listPackages: "legado:packages-list",
  getPackage: "legado:packages-get",
  createPackage: "legado:packages-create",
  updatePackage: "legado:packages-update",
  deletePackage: "legado:packages-delete",
  getContinuity: "legado:continuity-get",
  confirmActivity: "legado:continuity-confirm",
  setCheckinInterval: "legado:continuity-interval",
  listReviewCases: "legado:review-list",
  takeCase: "legado:review-take",
  approveCase: "legado:review-approve",
  rejectCase: "legado:review-reject",
  listReceived: "legado:received-list",
  unlockReceived: "legado:received-unlock",
  getReceived: "legado:received-get",
  downloadReceivedDocument: "legado:received-download",
  revealSecret: "legado:received-secret",
  saveTextFile: "legado:save-text",
  exportData: "legado:export",
  previewPerson: "legado:preview-person",
  getReadiness: "legado:readiness",
  downloadGuide: "legado:guide",
  downloadReceivedGuide: "legado:received-guide",
  getService: "legado:service-get",
  simulatePayment: "legado:service-pay",
  activatePolicy: "legado:service-activate",
  listPolicies: "legado:insurer-list",
  createPolicy: "legado:insurer-create",
  checkPasswordLocal: "legado:password-check-local",
  checkPasswordBreaches: "legado:password-check-breaches",
} as const;

export const SUPPORTED_API_VERSION = 1;
export const HEALTH_PATH = "/api/v1/health/";
