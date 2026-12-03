import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { AccountInfo, ApiError, User } from "../shared/types";
import { MfaSection } from "./MfaSection";
import { PasswordReviewInline, PasswordReviewTool } from "./PasswordReview";
import { ErrorBox, Field, formatDateTime, getBridge } from "./ui";

const ROLE_TEXT: Record<User["role"], string> = {
  titular: "Titular: preparas tu propio legado.",
  revisor: "Revisión (demo): revisas casos con datos mínimos.",
  aseguradora: "Aseguradora (demo): ves la referencia y el estado de los servicios de tu organización.",
};

/** «Mi cuenta» (SPEC D-06): nombre visible, contraseña y sesiones abiertas. */
export function AccountView(props: { onUserChanged: (user: User) => void; onSignedOut: () => void }) {
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    const r = await getBridge().getAccount();
    if (r.ok) {
      setInfo(r.data);
      setLoadError(null);
    } else setLoadError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <section className="cuenta" aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Mi cuenta
      </h1>
      <p className="intro">Tus datos de acceso: el nombre que ven los demás, la contraseña, la verificación en dos pasos, el código de recuperación y las sesiones abiertas.</p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={loadError} onRetry={() => void load()} />
      {info === null && !loadError && (
        <p className="muted" role="status">
          Cargando tu cuenta…
        </p>
      )}
      {info && (
        <>
          <div className="card" data-testid="account">
            <dl className="details">
              <div>
                <dt>Correo</dt>
                <dd>{info.user.email}</dd>
              </div>
              <div>
                <dt>Verificación del correo</dt>
                <dd data-testid="email-status">
                  {info.email_verified_at
                    ? `Verificado el ${formatDateTime(info.email_verified_at)}`
                    : info.email_verification_available
                      ? "Sin verificar"
                      : "Sin verificar (esta versión no envía correos)"}
                </dd>
              </div>
              <div>
                <dt>Tipo de cuenta</dt>
                <dd>{ROLE_TEXT[info.user.role]}</dd>
              </div>
            </dl>
          </div>
          {!info.email_verified_at && info.email_verification_available && (
            <EmailVerification onVerified={(message) => { setStatus(message); void load(); }} />
          )}
          <NameForm
            current={info.user.display_name}
            onSaved={(next) => {
              setInfo(next);
              props.onUserChanged(next.user);
              setStatus(`Nombre cambiado a «${next.user.display_name}».`);
            }}
          />
          <PasswordForm onChanged={(message) => { setStatus(message); void load(); }} />
          <PasswordReviewTool />
          <MfaSection onStatus={setStatus} />
          <RecoverySection />
          <Sessions info={info} onSignedOut={props.onSignedOut} />
        </>
      )}
    </section>
  );
}

function NameForm(props: { current: string; onSaved: (info: AccountInfo) => void }) {
  const [name, setName] = useState(props.current);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { display_name: ["Escribe un nombre."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().updateDisplayName(name);
    setBusy(false);
    if (r.ok) {
      setError(null);
      props.onSaved(r.data);
    } else setError(r.error);
  };

  return (
    <form className="form card" onSubmit={(e) => void submit(e)} noValidate aria-labelledby="titulo-nombre" aria-busy={busy}>
      <h2 id="titulo-nombre">Nombre visible</h2>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Nombre visible" required help="Es el nombre que verán tus personas de confianza." errors={error?.fields?.display_name}>
        {(a) => <input {...a} autoComplete="nickname" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy || name.trim() === props.current}>
          {busy ? "Guardando…" : "Guardar nombre"}
        </button>
      </div>
    </form>
  );
}

function PasswordForm(props: { onChanged: (message: string) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fields: Record<string, string[]> = {};
    if (!current) fields.current_password = ["Escribe tu contraseña actual."];
    if (!next) fields.new_password = ["Escribe la contraseña nueva."];
    else if (next !== repeat) fields.repeat = ["Las dos contraseñas nuevas no coinciden."];
    if (Object.keys(fields).length) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields });
      return;
    }
    setBusy(true);
    const r = await getBridge().changePassword(current, next);
    setBusy(false);
    if (r.ok) {
      setError(null);
      setCurrent("");
      setNext("");
      setRepeat("");
      props.onChanged(r.data);
    } else setError(r.error);
  };

  return (
    <form className="form card" onSubmit={(e) => void submit(e)} noValidate aria-labelledby="titulo-contrasena" aria-busy={busy}>
      <h2 id="titulo-contrasena">Cambiar la contraseña</h2>
      <p className="hint">
        Esta sesión sigue abierta; las demás (en otros equipos) se cierran. Te recomendamos guardarla en un gestor de
        contraseñas.
      </p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Contraseña actual" required errors={error?.fields?.current_password}>
        {(a) => <input {...a} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
      </Field>
      <Field
        label="Contraseña nueva"
        required
        help="Al menos 12 caracteres. Evita contraseñas habituales o parecidas a tu nombre o correo."
        errors={error?.fields?.new_password}
      >
        {(a) => <input {...a} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
      </Field>
      <PasswordReviewInline password={next} />
      <Field label="Repite la contraseña nueva" required errors={error?.fields?.repeat}>
        {(a) => <input {...a} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Cambiando…" : "Cambiar contraseña"}
        </button>
      </div>
    </form>
  );
}

/** Código de recuperación nuevo (el anterior deja de valer). Exige la contraseña actual y se muestra una sola vez. */
function RecoverySection() {
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { current_password: ["Escribe tu contraseña actual."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().newRecoveryCode(current);
    setBusy(false);
    if (r.ok) {
      setError(null);
      setCurrent("");
      setCode(r.data);
    } else setError(r.error);
  };

  const save = async () => {
    if (!code) return;
    const r = await getBridge().saveTextFile(
      "codigo-recuperacion-legado-digital",
      `Código de recuperación de Legado Digital\n\n${code}\n\nGuárdalo en un gestor de contraseñas o en papel y borra este archivo después.\n`,
    );
    setStatus(r.ok ? (r.data.saved ? "Guardado. Muévelo a un lugar seguro y borra el archivo después." : "No se ha guardado.") : `No se ha podido guardar: ${r.error.message}`);
  };

  return (
    <form className="form card" onSubmit={(e) => void submit(e)} noValidate aria-labelledby="titulo-recuperacion" aria-busy={busy}>
      <h2 id="titulo-recuperacion">Código de recuperación</h2>
      <p className="hint">
        Sirve para elegir una contraseña nueva si olvidas la tuya. Si lo has perdido o crees que alguien lo ha visto, genera uno
        nuevo: el anterior dejará de valer.
      </p>
      {code ? (
        <div data-testid="new-recovery-code">
          <p className="recovery__code">
            <span className="sr-only">Tu código de recuperación nuevo: </span>
            <code>{code}</code>
          </p>
          <p>Solo se muestra ahora. Guárdalo en tu gestor de contraseñas o en papel.</p>
          <p className="sr-status" role="status" aria-live="polite">
            {status}
          </p>
          <div className="actions">
            <button type="button" className="btn btn--secondary" onClick={() => void save()}>
              Guardar como .txt
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setCode(null)}>
              Ya lo he guardado
            </button>
          </div>
        </div>
      ) : (
        <>
          <ErrorBox error={error && !error.fields ? error : null} />
          <Field label="Contraseña actual" required errors={error?.fields?.current_password}>
            {(a) => <input {...a} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn--secondary" disabled={busy}>
              {busy ? "Generando…" : "Generar un código nuevo"}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

function Sessions(props: { info: AccountInfo; onSignedOut: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);

  const closeAll = async () => {
    setBusy(true);
    const r = await getBridge().logoutAll();
    setBusy(false);
    if (r.ok) props.onSignedOut();
    else {
      setConfirming(false);
      setError(r.error);
    }
  };

  const n = props.info.sessions;
  return (
    <div className="card" aria-labelledby="titulo-sesiones" role="region">
      <h2 id="titulo-sesiones">Sesiones abiertas</h2>
      <p>
        {n === 1 ? "Solo tienes abierta esta sesión." : `Tienes ${n} sesiones abiertas (esta y ${n - 1} más).`} Si no la usas, esta
        se cierra sola el {formatDateTime(props.info.expiry)}. Cada vez que la usas se alarga, hasta un máximo de 7 días
        desde que entraste.
      </p>
      <ErrorBox error={error} />
      {confirming ? (
        <div className="confirm" role="group" aria-label="Confirmar cierre de todas las sesiones">
          <p>Se cerrarán todas tus sesiones, también esta. Tendrás que volver a entrar.</p>
          <div className="actions">
            <button ref={confirmButton} type="button" className="btn btn--danger" onClick={() => void closeAll()} disabled={busy}>
              {busy ? "Cerrando…" : "Sí, cerrar todas"}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setConfirming(false)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="btn btn--secondary" onClick={() => setConfirming(true)}>
            Cerrar sesión en todos los equipos
          </button>
        </div>
      )}
    </div>
  );
}

/** Verificar el correo (manual de login): se pide un código, llega por correo y se escribe aquí. */
function EmailVerification(props: { onVerified: (message: string) => void }) {
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const send = async () => {
    setBusy(true);
    const r = await getBridge().requestEmailVerification();
    setBusy(false);
    if (r.ok) {
      setError(null);
      setSent(r.data);
      setCode("");
      input.current?.focus();
    } else setError(r.error);
  };

  const confirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { code: ["Escribe el código que te ha llegado."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().confirmEmailVerification(code);
    setBusy(false);
    if (r.ok) {
      setError(null);
      props.onVerified(r.data);
    } else setError(r.error);
  };

  return (
    <form className="form card" onSubmit={(e) => void confirm(e)} noValidate aria-labelledby="titulo-verificar-correo" aria-busy={busy}>
      <h2 id="titulo-verificar-correo">Verificar el correo</h2>
      <p className="muted">
        Confirma que este correo es tuyo. Te enviamos un código que caduca en 24 horas y solo sirve una vez. En esta demo el
        mensaje queda en el buzón de desarrollo del servidor; no sale por internet.
      </p>
      {/* Los fallos del campo se ven junto al campo; el resto (código no válido, sin conexión), aquí. */}
      <ErrorBox error={error && !(error.kind === "validation" && error.fields?.code) ? error : null} />
      {sent && (
        <p className="notice notice--ok" role="status">
          {sent}
        </p>
      )}
      {sent ? (
        <>
          <Field label="Código de verificación" help="Diez letras y números, por ejemplo ABCDE-23456." errors={error?.fields?.code}>
            {(attrs) => (
              <input
                ref={input}
                {...attrs}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                maxLength={20}
              />
            )}
          </Field>
          <div className="actions">
            <button type="submit" className="btn" disabled={busy}>
              Verificar el correo
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => void send()} disabled={busy}>
              Enviar otro código
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button type="button" className="btn" onClick={() => void send()} disabled={busy}>
            Enviarme un código
          </button>
        </div>
      )}
    </form>
  );
}
