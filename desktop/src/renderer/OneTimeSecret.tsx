import { useEffect, useRef, useState } from "react";

import type { ReceivedSecret } from "../shared/types";
import { Icon } from "./icons";
import { formatDateTime, getBridge } from "./ui";

/**
 * Nota de un solo uso dentro de un paquete recibido. Antes de abrirla se muestra una ventana de aviso; al abrirla, el
 * servidor la borra, así que solo se puede leer una vez (y guardar como .txt en ese momento).
 */
export function OneTimeSecret({ grantId, secret, onChanged }: { grantId: number; secret: ReceivedSecret; onChanged: () => void }) {
  const [phase, setPhase] = useState<"closed" | "warning" | "shown">("closed");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const opener = useRef<HTMLButtonElement>(null);

  const reveal = async () => {
    const r = await getBridge().revealSecret(grantId);
    if (r.ok) {
      setText(r.data.text);
      setPhase("shown");
    } else {
      setError(r.error.message);
      setPhase("closed");
      onChanged();
    }
  };

  const close = () => {
    setPhase("closed");
    setText(""); // ya no queda en la memoria de la pantalla
    if (phase === "shown") onChanged();
    window.setTimeout(() => opener.current?.focus(), 0);
  };

  const save = async () => {
    const r = await getBridge().saveTextFile(secret.label, text);
    setStatus(r.ok ? (r.data.saved ? "Nota guardada como .txt en tu equipo. Esa copia no está cifrada: guárdala en un lugar seguro." : "Guardado cancelado.") : `No se ha podido guardar: ${r.error.message}`);
  };

  return (
    <div className="secret-card" data-testid="one-time-secret">
      <h4>Nota de un solo uso: «{secret.label}»</h4>
      {secret.state === "disponible" ? (
        <>
          <p className="muted">
            Se puede abrir una sola vez{secret.expires_at ? `, hasta el ${formatDateTime(secret.expires_at)}` : ""}.
          </p>
          <button ref={opener} type="button" className="btn btn--secondary" onClick={() => setPhase("warning")}>
            Abrir la nota
          </button>
        </>
      ) : (
        <p className="muted">
          {secret.state === "vista"
            ? "Ya la abriste una vez y se borró del servidor. No se puede volver a abrir."
            : "Caducó sin abrirse y se borró del servidor."}
        </p>
      )}
      {error && (
        <p className="field__errors" role="alert">
          <Icon name="aviso" size={16} className="icon--linea" />
          {error}
        </p>
      )}
      {phase !== "closed" && (
        <Dialog
          title={phase === "warning" ? "Antes de abrir la nota" : `«${secret.label}»`}
          onEscape={phase === "warning" ? close : undefined}
        >
          {phase === "warning" ? (
            <>
              <p>
                <strong>Por seguridad, esta nota solo se puede ver una vez.</strong> En cuanto la abras, se borrará del
                servidor y no podrás volver a abrirla, ni tú ni nadie.
              </p>
              <ul>
                <li>Ábrela cuando puedas leerla con calma y en un lugar privado.</li>
                <li>Si la necesitas más adelante, cópiala o guárdala como .txt en un sitio seguro antes de cerrar.</li>
                {secret.expires_at && <li>Si no la abres, caduca el {formatDateTime(secret.expires_at)} y se borra.</li>}
              </ul>
              <div className="actions">
                <button type="button" className="btn" onClick={() => void reveal()} autoFocus>
                  Abrir ahora
                </button>
                <button type="button" className="btn btn--secondary" onClick={close}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <>
              <pre className="secret-text" data-testid="secret-text">
                {text}
              </pre>
              <p className="notice notice--error">
                Esta nota ya se ha borrado del servidor. Cuando cierres esta ventana no podrás volver a verla.
              </p>
              <p className="sr-status" role="status" aria-live="polite">
                {status}
              </p>
              <div className="actions">
                <button type="button" className="btn btn--secondary" onClick={() => void save()}>
                  Guardar como .txt
                </button>
                <button type="button" className="btn" onClick={close} autoFocus>
                  He terminado, cerrar
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}

/** Ventana modal accesible: el foco se queda dentro y Escape cierra solo cuando se permite. */
function Dialog({ title, children, onEscape }: { title: string; children: React.ReactNode; onEscape?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    el?.querySelector<HTMLElement>("[autofocus], button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onEscape) onEscape();
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>("button, a[href], input, textarea")];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape]);
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="titulo-dialogo" ref={box}>
        <h2 id="titulo-dialogo">{title}</h2>
        {children}
      </div>
    </div>
  );
}
