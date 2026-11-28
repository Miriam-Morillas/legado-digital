import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { ApiError, MfaSetup, MfaStatus } from "../shared/types";
import { Icon } from "./icons";
import { ErrorBox, Field, formatDate, getBridge, PasswordInput } from "./ui";

type Stage =
  | { kind: "idle" }
  | { kind: "password" }
  | { kind: "scan"; setup: MfaSetup }
  | { kind: "codes"; codes: string[]; closed?: number }
  | { kind: "disable" }
  | { kind: "renew" };

/**
 * «Mi cuenta» → verificación en dos pasos (TOTP estándar). Activar exige la contraseña y un primer código de la app;
 * desactivar, la contraseña y un código. Los códigos de respaldo se muestran una sola vez.
 */
export function MfaSection({ onStatus }: { onStatus: (message: string) => void }) {
  const [state, setState] = useState<MfaStatus | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    const r = await getBridge().getMfa();
    if (r.ok) {
      setState(r.data);
      setLoadError(null);
    } else setLoadError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const done = (message: string) => {
    onStatus(message);
    setStage({ kind: "idle" });
    void load();
  };

  return (
    <div className="card mfa" role="region" aria-labelledby="titulo-mfa" data-testid="mfa">
      <h2 id="titulo-mfa">
        <Icon name="candado" />
        Verificación en dos pasos
      </h2>
      <ErrorBox error={loadError} onRetry={() => void load()} />
      {state?.recovery_request && (
        <div className="notice notice--error" role="status" data-testid="mfa-recovery-pending">
          <h3 className="notice__title">Solicitud de recuperación asistida pendiente</h3>
          <p>
            El {formatDate(state.recovery_request.created_at)} se pidió desactivar tu verificación en dos pasos. Una persona revisora podría
            aprobarla a partir del {formatDate(state.recovery_request.available_at)}. Si no has sido tú, cancélala y cambia tu contraseña: quien
            la pidió la conocía.
          </p>
          <button
            type="button"
            className="btn btn--secondary"
            disabled={cancelling}
            onClick={async () => {
              setCancelling(true);
              const r = await getBridge().cancelMfaRecovery();
              setCancelling(false);
              onStatus(r.ok ? "Recuperación asistida cancelada." : `No se ha podido cancelar: ${r.error.message}`);
              void load();
            }}
          >
            {cancelling ? "Cancelando…" : "No he sido yo: cancelar la solicitud"}
          </button>
        </div>
      )}
      {state && stage.kind === "idle" && (
        <>
          {state.enabled ? (
            <p className="mfa__state mfa__state--on" data-testid="mfa-state">
              <Icon name="hecho" size={18} /> Activada desde el {formatDate(state.enabled_at)}. Te quedan {state.backup_codes_left} códigos de respaldo.
            </p>
          ) : (
            <p className="mfa__state" data-testid="mfa-state">
              Desactivada. Con ella, para entrar hará falta, además de la contraseña, un código de 6 cifras de una app de
              autenticación del móvil (por ejemplo Aegis, FreeOTP, Microsoft Authenticator o Google Authenticator).
            </p>
          )}
          <div className="actions">
            {state.enabled ? (
              <>
                <button type="button" className="btn btn--secondary" onClick={() => setStage({ kind: "renew" })}>
                  Generar códigos de respaldo nuevos
                </button>
                <button type="button" className="btn btn--danger-quiet" onClick={() => setStage({ kind: "disable" })}>
                  Desactivar
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setStage({ kind: "password" })}>
                <Icon name="candado" size={18} />
                Activar la verificación en dos pasos
              </button>
            )}
          </div>
        </>
      )}
      {stage.kind === "password" && (
        <PasswordStep
          intro="Paso 1 de 3. Confirma que eres tú."
          submitLabel="Continuar"
          onCancel={() => setStage({ kind: "idle" })}
          onSubmit={async (password) => {
            const r = await getBridge().mfaSetup(password);
            if (r.ok) setStage({ kind: "scan", setup: r.data });
            return r.ok ? null : r.error;
          }}
        />
      )}
      {stage.kind === "scan" && (
        <ScanStep setup={stage.setup} onCancel={() => setStage({ kind: "idle" })} onConfirmed={(codes, closed) => setStage({ kind: "codes", codes, closed })} />
      )}
      {stage.kind === "codes" && (
        <BackupCodes
          codes={stage.codes}
          closed={stage.closed}
          onDone={() => done(stage.closed === undefined ? "Códigos de respaldo nuevos guardados." : "Verificación en dos pasos activada.")}
        />
      )}
      {stage.kind === "renew" && (
        <PasswordAndCodeStep
          intro="Los códigos de respaldo anteriores dejarán de valer. Confirma con tu contraseña y un código de la app."
          submitLabel="Generar códigos nuevos"
          danger={false}
          onCancel={() => setStage({ kind: "idle" })}
          onSubmit={async (password, code) => {
            const r = await getBridge().mfaNewBackupCodes(password, code);
            if (r.ok) setStage({ kind: "codes", codes: r.data });
            return r.ok ? null : r.error;
          }}
        />
      )}
      {stage.kind === "disable" && (
        <PasswordAndCodeStep
          intro="Sin la verificación en dos pasos, bastará la contraseña para entrar. Para desactivarla, confirma con tu contraseña y un código."
          submitLabel="Desactivar"
          danger
          onCancel={() => setStage({ kind: "idle" })}
          onSubmit={async (password, code) => {
            const r = await getBridge().mfaDisable(password, code);
            if (r.ok) done("Verificación en dos pasos desactivada.");
            return r.ok ? null : r.error;
          }}
        />
      )}
    </div>
  );
}

function PasswordStep(props: { intro: string; submitLabel: string; onCancel: () => void; onSubmit: (password: string) => Promise<ApiError | null> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { current_password: ["Escribe tu contraseña."] } });
      return;
    }
    setBusy(true);
    const err = await props.onSubmit(password);
    setBusy(false);
    setError(err);
  };
  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy}>
      <p className="hint">{props.intro}</p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Contraseña actual" required errors={error?.fields?.current_password}>
        {(a) => <PasswordInput {...a} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Comprobando…" : props.submitLabel}
        </button>
        <button type="button" className="btn btn--link" onClick={props.onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ScanStep({ setup, onCancel, onConfirmed }: { setup: MfaSetup; onCancel: () => void; onConfirmed: (codes: string[], closed: number) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { code: ["Escribe las 6 cifras que muestra la app."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().mfaConfirm(code);
    setBusy(false);
    if (r.ok) onConfirmed(r.data.codes, r.data.sessionsClosed);
    else setError(r.error);
  };
  const grouped = setup.secret.replace(/(.{4})/g, "$1 ").trim();
  return (
    <form className="form mfa__scan" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy}>
      <p className="hint">Paso 2 de 3. Añade la cuenta en tu app de autenticación y escribe el código que te muestre.</p>
      <div className="mfa__pair">
        <QrCode rows={setup.qr} />
        <div className="mfa__manual">
          <p>
            <strong>Escanea el código</strong> con la app. Si no puedes, elige «introducir clave» y escribe esta:
          </p>
          <p className="recovery__code">
            <span className="sr-only">Clave para la app: </span>
            <code data-testid="mfa-secret">{grouped}</code>
          </p>
          <p className="muted">Tipo: basada en el tiempo, 6 cifras, cada 30 segundos. No compartas esta clave con nadie.</p>
        </div>
      </div>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Código de la app" required help="Las 6 cifras que aparecen ahora en la app." errors={error?.fields?.code}>
        {(a) => <input {...a} className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Comprobando…" : "Activar"}
        </button>
        <button type="button" className="btn btn--link" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Dibuja el QR a partir de la matriz (sin imágenes ni datos externos). Oscuro sobre blanco para que la cámara lo lea. */
function QrCode({ rows }: { rows: string[] }) {
  const size = rows.length;
  if (!size) return null;
  const margin = 4;
  let d = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "1") d += `M${x + margin} ${y + margin}h1v1h-1z`;
  });
  const total = size + margin * 2;
  return (
    <svg className="mfa__qr" viewBox={`0 0 ${total} ${total}`} role="img" aria-label="Código QR para añadir la cuenta en tu app de autenticación" shapeRendering="crispEdges">
      {/* Colores de la marca con el máximo contraste (marfil y azul tinta) para que la cámara lo lea */}
      <rect width={total} height={total} fill="var(--c-superficie)" />
      <path d={d} fill="var(--c-azul-profundo)" />
    </svg>
  );
}

function BackupCodes({ codes, closed, onDone }: { codes: string[]; closed?: number; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState("");
  const save = async () => {
    const text =
      "Códigos de respaldo de Legado Digital (verificación en dos pasos)\n\n" +
      codes.join("\n") +
      "\n\nCada código sirve una sola vez para entrar si no tienes el móvil. Guárdalos en un gestor de contraseñas o en papel y borra este archivo después.\n";
    const r = await getBridge().saveTextFile("codigos-respaldo-legado-digital", text);
    setStatus(r.ok ? (r.data.saved ? "Guardados. Muévelos a un lugar seguro y borra el archivo después." : "No se han guardado.") : `No se han podido guardar: ${r.error.message}`);
  };
  return (
    <div className="mfa__codes" data-testid="mfa-backup-codes">
      <p className="hint">
        {closed === undefined ? "Códigos nuevos" : "Paso 3 de 3"}. Guarda estos códigos de respaldo: cada uno sirve una vez si pierdes el móvil. Solo se
        muestran ahora.
      </p>
      {closed !== undefined && closed > 0 && (
        <p className="notice notice--ok" role="status">
          Por seguridad, se {closed === 1 ? "ha cerrado la sesión abierta" : `han cerrado las ${closed} sesiones abiertas`} en otros equipos.
        </p>
      )}
      <ol className="mfa__list">
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={() => void save()}>
          Guardar como .txt
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Los he guardado en un lugar seguro
      </label>
      <div className="actions">
        <button type="button" className="btn" disabled={!saved} onClick={onDone}>
          Terminar
        </button>
      </div>
    </div>
  );
}

function PasswordAndCodeStep(props: {
  intro: string;
  submitLabel: string;
  danger: boolean;
  onCancel: () => void;
  onSubmit: (password: string, code: string) => Promise<ApiError | null>;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const err = await props.onSubmit(password, code);
    setBusy(false);
    setError(err);
  };
  return (
    <form className="form" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy}>
      <p className="hint">{props.intro}</p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Contraseña actual" required errors={error?.fields?.current_password}>
        {(a) => <PasswordInput {...a} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field label="Código de la app o de respaldo" required errors={error?.fields?.code}>
        {(a) => <input {...a} className="code-input" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className={props.danger ? "btn btn--danger" : "btn"} disabled={busy}>
          {busy ? "Comprobando…" : props.submitLabel}
        </button>
        <button type="button" className="btn btn--link" onClick={props.onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
