import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import type { PasswordCheck } from "../shared/types";
import { Icon } from "./icons";
import { latestOnly, runReview } from "./passwordReviewLogic";
import { Field, formatDateTime, getBridge, PasswordInput } from "./ui";

/**
 * Revisión de contraseñas (SECURITY §6 ter). Nunca se ejecuta sola ni al escribir: solo al pulsar un botón.
 * La interfaz no calcula hashes ni tiene red; se lo pide al proceso principal, que no pasa por el servidor de Legado.
 */

const PRIVACY_NOTE =
  "Para comprobar filtraciones, la app calcula en este equipo una huella (SHA-1) de la contraseña y envía a Pwned Passwords " +
  "solo sus 5 primeros caracteres; la comparación se hace aquí. La contraseña no sale de este equipo, no pasa por el servidor " +
  "de Legado y no se guarda. Como en cualquier conexión, ese servicio ve la dirección IP desde la que se consulta.";
const PRIVACY_SHORT =
  "Opcional. Consulta Pwned Passwords enviando solo 5 caracteres de una huella de la contraseña; la contraseña no sale de este equipo.";

function times(n: number): string {
  return n === 1 ? "1 vez" : `${n.toLocaleString("es-ES")} veces`;
}

function describe(r: PasswordCheck): { title: string; body: string; tone: "ok" | "warn" | "neutral" } {
  switch (r.kind) {
    case "common":
      return {
        title: "Es una contraseña muy común",
        body: "Coincide con una contraseña o un patrón habitual (o es demasiado corta). Es de las primeras que se prueban: mejor elige otra, por ejemplo una frase de varias palabras.",
        tone: "warn",
      };
    case "not-common":
      return {
        title: "No está en la lista local de contraseñas comunes",
        body: "Es solo una primera revisión en este equipo, sin conexión. No garantiza que sea segura.",
        tone: "neutral",
      };
    case "pwned":
      return {
        title: `Aparece en filtraciones conocidas (${times(r.count)})`,
        body: "Esta contraseña se ha publicado en filtraciones de otros servicios. Si la usas en algún sitio, cámbiala allí, desde la web o la app de ese servicio, y no la uses para algo nuevo. Legado Digital no cambia ninguna contraseña por ti.",
        tone: "warn",
      };
    case "not-found":
      return {
        title: "Sin coincidencias en la fuente consultada",
        body: "No aparece hoy en Pwned Passwords. Esto no garantiza que sea segura: puede ser fácil de adivinar o filtrarse más adelante.",
        tone: "ok",
      };
    case "unavailable":
      return {
        title: "No se ha podido comprobar",
        body: "No hay conexión con Pwned Passwords, no ha respondido a tiempo o su respuesta no se ha podido usar. No se ha enviado la contraseña. Puedes intentarlo más tarde.",
        tone: "neutral",
      };
    case "invalid":
      return { title: "No se ha podido comprobar", body: r.message, tone: "neutral" };
  }
}

function Results({ results }: { results: PasswordCheck[] }) {
  return (
    <ul className="pw-results" data-testid="password-results">
      {results.map((r) => {
        const d = describe(r);
        return (
          <li key={r.source} className={`pw-result pw-result--${d.tone}`}>
            <p className="pw-result__title">
              <Icon name={d.tone === "ok" ? "hecho" : "avisos"} size={18} />
              <strong>{d.title}</strong>
            </p>
            <p>{d.body}</p>
            <p className="pw-result__meta">
              Fuente: {r.source}. Comprobado el {formatDateTime(r.checkedAt)}.
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** Ejecuta la revisión local y, si se pide, la de filtraciones. Los resultados se borran si cambia la contraseña. */
function useReview(password: string) {
  const [results, setResults] = useState<PasswordCheck[]>([]);
  const [busy, setBusy] = useState<"local" | "online" | null>(null);
  const [status, setStatus] = useState("");
  const runs = useRef(latestOnly());
  useEffect(() => {
    runs.current.cancel();
    setResults([]);
    setBusy(null);
    setStatus("");
  }, [password]);

  const review = async (online: boolean) => {
    const isLatest = runs.current.start();
    setBusy(online ? "online" : "local");
    setStatus(online ? "Comprobando en filtraciones conocidas…" : "Revisando en este equipo…");
    const out = await runReview(getBridge(), password, online);
    if (!isLatest()) return; // la contraseña ha cambiado mientras tanto: este resultado ya no corresponde
    setResults(out);
    setBusy(null);
    setStatus(out.map((r) => describe(r).title).join(". ") + ".");
  };
  return { results, busy, status, review };
}

/** Botón opcional junto a un campo de contraseña nueva (registro y cambio de contraseña). */
export function PasswordReviewInline({ password }: { password: string }) {
  const { results, busy, status, review } = useReview(password);
  const noteId = useId();
  return (
    <div className="pw-inline">
      <button
        type="button"
        className="btn btn--link"
        onClick={() => void review(true)}
        disabled={busy !== null || !password}
        aria-describedby={noteId}
      >
        <Icon name="avisos" size={18} />
        {/* Prefijo oculto: en «Mi cuenta» hay otro botón con el mismo texto (el de «Revisar una contraseña»). */}
        <span className="sr-only">Contraseña nueva: </span>
        {busy ? "Comprobando…" : "Comprobar en filtraciones conocidas"}
      </button>
      <p className="pw-inline__note" id={noteId}>
        {PRIVACY_SHORT}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      {results.length > 0 && <Results results={results} />}
    </div>
  );
}

/** Herramienta de «Mi cuenta»: revisar cualquier contraseña (por ejemplo, la de otro servicio). */
export function PasswordReviewTool() {
  const [password, setPassword] = useState("");
  const { results, busy, status, review } = useReview(password);
  const [error, setError] = useState<string[] | undefined>();

  const start = (e: FormEvent | null, online: boolean) => {
    e?.preventDefault();
    if (!password) {
      setError(["Escribe la contraseña que quieres revisar."]);
      return;
    }
    setError(undefined);
    void review(online);
  };

  return (
    <form className="form card" onSubmit={(e) => start(e, false)} noValidate aria-labelledby="titulo-revisar" aria-busy={busy !== null}>
      <h2 id="titulo-revisar">Revisar una contraseña</h2>
      <p className="hint">
        Puedes revisar una contraseña que uses aquí o en otro servicio. Primero se compara con una lista de contraseñas comunes
        incluida en la app, sin conexión. La comprobación en filtraciones conocidas es opcional y solo se hace si la pulsas.
      </p>
      <p className="hint">{PRIVACY_NOTE}</p>
      <Field label="Contraseña que quieres revisar" errors={error}>
        {(a) => <PasswordInput {...a} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn--secondary" disabled={busy !== null}>
          <Icon name="candado" size={18} />
          {busy === "local" ? "Revisando…" : "Revisar en este equipo"}
        </button>
        <button type="button" className="btn btn--secondary" disabled={busy !== null} onClick={() => start(null, true)}>
          <Icon name="avisos" size={18} />
          {busy === "online" ? "Comprobando…" : "Comprobar en filtraciones conocidas"}
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      {results.length > 0 && <Results results={results} />}
    </form>
  );
}
