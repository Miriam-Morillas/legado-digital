import { useEffect, useRef, useState, type FormEvent } from "react";

import type { ApiError, Persistence, User } from "../shared/types";
import { useMode } from "./mode";
import { PasswordReviewInline } from "./PasswordReview";
import { ErrorBox, Field, getBridge, PasswordInput } from "./ui";
import { WelcomeScene } from "./WelcomeScene";

type Mode = "login" | "mfa" | "mfa-lost" | "register" | "forgot" | "reset" | "recover" | "code";

export function AuthScreen({ persistence, onSignedIn }: { persistence: Persistence; onSignedIn: (user: User) => void }) {
  const [mode, setMode] = useState<Mode>("login");
  const [notice, setNotice] = useState<string | null>(null);
  const appMode = useMode();
  // Código de recuperación recién emitido (al registrarse o al recuperar): se enseña una sola vez.
  const [issued, setIssued] = useState<{ code: string; then: () => void } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const go = (next: Mode, message: string | null = null) => {
    setNotice(message);
    setMode(next);
  };
  useEffect(() => heading.current?.focus(), [mode]);

  const titles: Record<Mode, string> = {
    login: "Iniciar sesión",
    mfa: "Verificación en dos pasos",
    "mfa-lost": "Recuperación asistida",
    register: "Crear una cuenta",
    forgot: "Recuperar la contraseña",
    reset: "Escribir el código de recuperación",
    recover: "Recuperar tu cuenta",
    code: "Guarda tu código de recuperación",
  };

  return (
    <main className="access" id="contenido">
      <WelcomeScene />
      <div className="access__panel">
      <h1 ref={heading} tabIndex={-1}>
        {titles[mode]}
      </h1>
      {(mode === "login" || mode === "register") && (
        <nav className="segmented" aria-label="Acceso">
          <button type="button" className="segmented__option" aria-current={mode === "login" ? "page" : undefined} onClick={() => go("login")}>
            Ya tengo cuenta
          </button>
          <button type="button" className="segmented__option" aria-current={mode === "register" ? "page" : undefined} onClick={() => go("register")}>
            Es mi primera vez
          </button>
        </nav>
      )}
      {notice && (
        <div className="notice notice--ok" role="status">
          <p>{notice}</p>
        </div>
      )}
      {persistence === "memory_only" && (
        <div className="notice" role="note">
          <p>
            Este equipo no tiene un almacén seguro de contraseñas disponible, así que la app no recordará tu sesión al
            cerrarla (no la guarda sin cifrar). Tendrás que volver a entrar cada vez.
          </p>
        </div>
      )}

      {mode === "login" && (
        <LoginForm onSignedIn={onSignedIn} onMfa={() => go("mfa")} onForgot={() => go(appMode === "real" ? "recover" : "forgot")} />
      )}
      {mode === "mfa" && (
        <MfaForm
          onSignedIn={onSignedIn}
          onLost={() => go("mfa-lost")}
          onBack={() => {
            void getBridge().cancelMfa();
            go("login");
          }}
        />
      )}
      {mode === "mfa-lost" && (
        <MfaLostPanel
          onBack={() => go("mfa")}
          onDone={() => {
            void getBridge().cancelMfa();
            go("login");
          }}
        />
      )}
      {mode === "register" && (
        <RegisterForm
          onRegistered={(user, code) => {
            if (!code) return onSignedIn(user);
            setIssued({ code, then: () => onSignedIn(user) });
            go("code");
          }}
        />
      )}
      {mode === "code" && issued && <RecoveryCodePanel code={issued.code} onContinue={issued.then} />}
      {mode === "recover" && (
        <RecoverForm
          onRecovered={(detail, code) => {
            setIssued({ code, then: () => go("login", "Contraseña cambiada. Ya puedes entrar con la nueva.") });
            go("code", detail);
          }}
          onBack={() => go("login")}
        />
      )}
      {mode === "forgot" && (
        <ForgotForm
          onSent={(message) => go("reset", message)}
          onHaveCode={() => go("reset")}
          onRecoveryCode={() => go("recover")}
          onBack={() => go("login")}
        />
      )}
      {mode === "reset" && <ResetForm onDone={(message) => go("login", message)} onBack={() => go("forgot")} />}
      </div>
    </main>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function LoginForm({ onSignedIn, onMfa, onForgot }: { onSignedIn: (u: User) => void; onMfa: () => void; onForgot: () => void }) {
  const appMode = useMode();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await getBridge().login(email, password);
      if (!r.ok) setError(r.error);
      else if ("mfaRequired" in r.data) onMfa();
      else onSignedIn(r.data);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <ErrorBox error={error} />
      <Field label="Correo electrónico" required errors={error?.fields?.email}>
        {(a) => <input {...a} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Contraseña" required errors={error?.fields?.password}>
        {(a) => (
          <PasswordInput {...a} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        )}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
        <button type="button" className="btn btn--link" onClick={onForgot}>
          He olvidado mi contraseña
        </button>
      </div>
      {appMode === "demo" && (
      <details className="demo-help">
        <summary>¿Cuentas de prueba?</summary>
        <p>
          El servidor de la demo puede crear cuentas ficticias con <code>python manage.py seed_demo</code> (por ejemplo,{" "}
          <code>ana@demo.legado.test</code>). La contraseña común queda en <code>backend/var/cuentas-demo.txt</code>, en el
          equipo del servidor.
        </p>
      </details>
      )}
    </form>
  );
}

function RegisterForm({ onRegistered }: { onRegistered: (u: User, recoveryCode: string) => void }) {
  const appMode = useMode();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { repeat: ["Las contraseñas no coinciden."] } });
      return;
    }
    void run(async () => {
      const r = await getBridge().register(email, name, password);
      if (r.ok) onRegistered(r.data.user, r.data.recoveryCode);
      else setError(r.error);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <p className="hint">
        {appMode === "demo"
          ? "Usa datos ficticios: es una demo. Las cuentas nuevas son de titular, para preparar tu propio legado."
          : "Crea tu cuenta para preparar tu legado digital. Al terminar te daremos un código de recuperación: guárdalo bien."}
      </p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Nombre visible" required errors={error?.fields?.display_name}>
        {(a) => <input {...a} autoComplete="nickname" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="Correo electrónico" required errors={error?.fields?.email}>
        {(a) => <input {...a} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field
        label="Contraseña"
        required
        help="Al menos 12 caracteres. Evita contraseñas habituales o parecidas a tu nombre o correo."
        errors={error?.fields?.password}
      >
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <PasswordReviewInline password={password} />
      <Field label="Repite la contraseña" required errors={error?.fields?.repeat}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Creando la cuenta…" : "Crear cuenta"}
        </button>
      </div>
    </form>
  );
}

function ForgotForm(props: { onSent: (message: string) => void; onHaveCode: () => void; onRecoveryCode: () => void; onBack: () => void }) {
  const [email, setEmail] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await getBridge().requestPasswordReset(email);
      if (r.ok) props.onSent(r.data);
      else setError(r.error);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <p>
        Te enviaremos un código para elegir una contraseña nueva. En esta demo no se envían correos por internet: el
        mensaje queda en el buzón de desarrollo del servidor (la carpeta <code>backend/var/correo-desarrollo</code>).
      </p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Correo de tu cuenta" required errors={error?.fields?.email}>
        {(a) => <input {...a} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Enviando…" : "Enviar el código"}
        </button>
        <button type="button" className="btn btn--link" onClick={props.onHaveCode}>
          Ya tengo un código
        </button>
        <button type="button" className="btn btn--link" onClick={props.onRecoveryCode}>
          Usar mi código de recuperación
        </button>
        <button type="button" className="btn btn--link" onClick={props.onBack}>
          Volver a iniciar sesión
        </button>
      </div>
    </form>
  );
}

function ResetForm({ onDone, onBack }: { onDone: (message: string) => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { repeat: ["Las contraseñas no coinciden."] } });
      return;
    }
    void run(async () => {
      const r = await getBridge().confirmPasswordReset(code, password);
      if (r.ok) onDone(r.data);
      else setError(r.error);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Código de recuperación" required help="Cópialo tal cual del mensaje. Caduca en una hora." errors={error?.fields?.code}>
        {(a) => <input {...a} autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      <Field label="Contraseña nueva" required help="Al menos 12 caracteres." errors={error?.fields?.new_password}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field label="Repite la contraseña nueva" required errors={error?.fields?.repeat}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Guardando…" : "Cambiar la contraseña"}
        </button>
        <button type="button" className="btn btn--link" onClick={onBack}>
          Pedir otro código
        </button>
      </div>
    </form>
  );
}

/** Muestra el código de recuperación una sola vez y no deja seguir hasta confirmar que se ha guardado. */
function RecoveryCodePanel({ code, onContinue }: { code: string; onContinue: () => void }) {
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState("");

  const saveTxt = async () => {
    const text =
      `Código de recuperación de Legado Digital\n\n${code}\n\n` +
      "Sirve para elegir una contraseña nueva si olvidas la tuya. Guárdalo en un gestor de contraseñas (Bitwarden, KeePassXC…) o en papel, y borra este archivo después.\n";
    const r = await getBridge().saveTextFile("codigo-recuperacion-legado-digital", text);
    setStatus(
      r.ok
        ? r.data.saved
          ? "Guardado. Muévelo a un lugar seguro y borra el archivo después."
          : "No se ha guardado."
        : `No se ha podido guardar: ${r.error.message}`,
    );
  };

  return (
    <div className="card recovery" data-testid="recovery-code">
      <p>
        Si un día olvidas tu contraseña, este código te permitirá elegir una nueva. <strong>Solo se muestra ahora</strong>: no
        se envía por correo y nadie, tampoco el servicio, puede volver a verlo.
      </p>
      <p className="recovery__code">
        <span className="sr-only">Tu código de recuperación: </span>
        <code>{code}</code>
      </p>
      <ul>
        <li>Guárdalo en tu gestor de contraseñas (Bitwarden, KeePassXC…) o apúntalo en papel en un lugar seguro.</li>
        <li>No lo compartas: con él y tu correo se puede cambiar tu contraseña.</li>
        <li>Si lo pierdes, puedes generar uno nuevo en «Mi cuenta» mientras recuerdes tu contraseña. En «Ayuda» se explica qué hacer si pierdes las dos cosas.</li>
      </ul>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={() => void saveTxt()}>
          Guardar como .txt
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Lo he guardado en un lugar seguro
      </label>
      <div className="actions">
        <button type="button" className="btn" disabled={!saved} onClick={onContinue}>
          Continuar
        </button>
      </div>
    </div>
  );
}

function RecoverForm({ onRecovered, onBack }: { onRecovered: (detail: string, code: string) => void; onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { repeat: ["Las contraseñas no coinciden."] } });
      return;
    }
    void run(async () => {
      const r = await getBridge().recoverWithCode(email, code, password);
      if (r.ok) onRecovered(r.data.detail, r.data.recoveryCode);
      else setError(r.error);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <p>Usa el código de recuperación que guardaste al crear la cuenta. Después recibirás uno nuevo.</p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Correo de tu cuenta" required errors={error?.fields?.email}>
        {(a) => <input {...a} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field
        label="Código de recuperación"
        required
        help="Por ejemplo: ABCDE-FGHJK-MNPQR-STUVW. Da igual mayúsculas, minúsculas o guiones."
        errors={error?.fields?.recovery_code}
      >
        {(a) => <input {...a} autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      <Field label="Contraseña nueva" required help="Al menos 12 caracteres." errors={error?.fields?.new_password}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field label="Repite la contraseña nueva" required errors={error?.fields?.repeat}>
        {(a) => <PasswordInput {...a} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Comprobando…" : "Cambiar la contraseña"}
        </button>
        <button type="button" className="btn btn--link" onClick={onBack}>
          Volver a iniciar sesión
        </button>
      </div>
    </form>
  );
}

/** Segundo paso del acceso cuando la cuenta tiene verificación en dos pasos. */
function MfaForm({ onSignedIn, onBack, onLost }: { onSignedIn: (u: User) => void; onBack: () => void; onLost: () => void }) {
  const [code, setCode] = useState("");
  const { busy, error, setError, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { code: ["Escribe el código de tu app o uno de respaldo."] } });
      return;
    }
    void run(async () => {
      const r = await getBridge().loginMfa(code);
      if (r.ok) onSignedIn(r.data);
      else setError(r.error);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={busy}>
      <p className="hint">Tu contraseña es correcta. Para terminar, abre tu app de autenticación y escribe el código que muestra ahora.</p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field
        label="Código de verificación"
        required
        help="6 cifras de tu app. Si no tienes el móvil a mano, escribe uno de tus códigos de respaldo."
        errors={error?.fields?.code}
      >
        {(a) => (
          <input
            {...a}
            className="code-input"
            autoComplete="one-time-code"
            spellCheck={false}
            autoCapitalize="characters"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Comprobando…" : "Verificar y entrar"}
        </button>
        <button type="button" className="btn btn--link" onClick={onBack}>
          Volver a iniciar sesión
        </button>
      </div>
      <button type="button" className="btn btn--link mfa-lost-link" onClick={onLost}>
        He perdido el móvil y los códigos de respaldo
      </button>
    </form>
  );
}

/**
 * Recuperación asistida: explica el proceso antes de pedirla. Pedirla no da acceso ni desactiva nada por sí sola:
 * hay una espera de seguridad con aviso al correo y, al final, la decide una persona revisora.
 */
function MfaLostPanel({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const appMode = useMode();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [requested, setRequested] = useState<{ availableAt: string; created: boolean } | null>(null);

  const ask = async () => {
    setBusy(true);
    const r = await getBridge().requestMfaRecovery();
    setBusy(false);
    if (r.ok) setRequested(r.data);
    else setError(r.error);
  };

  if (requested) {
    const date = new Date(requested.availableAt).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    return (
      <div className="form" data-testid="mfa-recovery-requested">
        <div className="notice notice--ok" role="status">
          <p>
            {requested.created ? "Solicitud registrada." : "Ya tenías una solicitud en marcha."} Una persona revisora podrá decidirla a
            partir del <strong>{date}</strong>.
          </p>
        </div>
        <p>
          Hemos avisado al correo de la cuenta (en esta demo, el aviso queda en el buzón de desarrollo). Si encuentras el móvil antes,
          entra con él: la solicitud se cancelará sola.
        </p>
        <div className="actions">
          <button type="button" className="btn" onClick={onDone}>
            Entendido
          </button>
        </div>
      </div>
    );
  }

  if (appMode !== "demo") {
    // Versión real: sin correo saliente ni personas revisoras, este proceso no tendría sus protecciones; no se ofrece.
    return (
      <div className="form" data-testid="mfa-lost">
        <p>En esta versión no hay recuperación asistida. Para entrar sin el móvil, usa uno de los códigos de respaldo que guardaste al activar la verificación.</p>
        <p className="hint">El código de recuperación de la cuenta sirve para cambiar la contraseña, pero no desactiva la verificación en dos pasos.</p>
        <div className="actions">
          <button type="button" className="btn btn--link" onClick={onBack}>
            Volver al código
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="form" data-testid="mfa-lost">
      <p>Si has perdido a la vez el móvil y los códigos de respaldo, puedes pedir que se desactive la verificación en dos pasos. Por seguridad:</p>
      <ol className="steps-list">
        <li>Hay una espera de seguridad de varios días y avisamos al correo de tu cuenta (en esta demo, al buzón de desarrollo), por si no lo has pedido tú.</li>
        <li>Si entras antes con tu móvil, la solicitud se cancela sola.</li>
        <li>Pasada la espera, una persona revisora comprueba tu identidad y decide (en esta demo, esa comprobación es una simulación).</li>
        <li>Si cambias tu contraseña mientras tanto, la solicitud queda anulada.</li>
        <li>Si la aprueba, podrás entrar solo con tu contraseña y volver a activar la verificación.</li>
      </ol>
      <ErrorBox error={error} />
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void ask()}>
          {busy ? "Enviando…" : "Pedir la recuperación asistida"}
        </button>
        <button type="button" className="btn btn--link" onClick={onBack}>
          Volver al código
        </button>
      </div>
    </div>
  );
}
