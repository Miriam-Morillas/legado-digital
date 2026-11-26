import { useEffect, useRef, useState, type FormEvent } from "react";

import type { ApiError, User } from "../shared/types";
import { ErrorBox, Field, getBridge } from "./ui";

const MAX_ATTEMPTS = 5;

/**
 * Pantalla de bloqueo. Mientras se muestra, el resto de la app no está en la página (no queda información a la
 * vista ni en el árbol de la interfaz). Tras 5 contraseñas incorrectas se cierra la sesión.
 */
export function LockScreen(props: { user: User; reason: "inactividad" | "sistema" | "manual"; onUnlocked: () => void; onSignedOut: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const signOut = async () => {
    await getBridge().logout();
    props.onSignedOut();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError({ kind: "validation", message: "Revisa el formulario.", fields: { password: ["Escribe tu contraseña."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().verifyPassword(password);
    setBusy(false);
    setPassword("");
    if (r.ok) return props.onUnlocked();
    if (r.error.kind === "validation") {
      const next = failures + 1;
      setFailures(next);
      if (next >= MAX_ATTEMPTS) return void signOut();
      setError({
        kind: "validation",
        message: "Revisa el formulario.",
        fields: { password: [`La contraseña no es correcta. Te quedan ${MAX_ATTEMPTS - next} intentos antes de cerrar la sesión.`] },
      });
    } else if (r.error.kind === "unauthorized") {
      props.onSignedOut(); // la sesión ya había caducado en el servidor
    } else setError(r.error);
  };

  const why = {
    inactividad: "Se ha bloqueado tras un rato sin usarla, para que nadie vea tu información si te alejas del equipo.",
    sistema: "Se ha bloqueado porque el equipo se ha bloqueado o suspendido.",
    manual: "La has bloqueado tú.",
  }[props.reason];

  return (
    <main className="content content--narrow" id="contenido">
      <h1 ref={heading} tabIndex={-1}>
        La app está bloqueada
      </h1>
      <p className="intro">
        {why} Escribe tu contraseña para seguir donde estabas. Lo que no hubieras guardado en un formulario abierto se ha
        descartado.
      </p>
      <form className="form card" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy} data-testid="lock-screen">
        <p>
          <strong>{props.user.display_name}</strong> <span className="muted">({props.user.email})</span>
        </p>
        <ErrorBox error={error && !error.fields ? error : null} />
        <Field label="Contraseña" required errors={error?.fields?.password}>
          {(a) => <input {...a} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <div className="actions">
          <button type="submit" className="btn" disabled={busy}>
            {busy ? "Comprobando…" : "Desbloquear"}
          </button>
          <button type="button" className="btn btn--link" onClick={() => void signOut()}>
            No soy yo: cerrar sesión
          </button>
        </div>
      </form>
    </main>
  );
}
