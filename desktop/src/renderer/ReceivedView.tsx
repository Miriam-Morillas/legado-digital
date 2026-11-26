import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { ApiError, ReceivedDetail, ReceivedSummary } from "../shared/types";
import { OneTimeSecret } from "./OneTimeSecret";
import { useMode } from "./mode";
import { ErrorBox, Field, formatDate, getBridge } from "./ui";

/** Paquetes entregados a esta cuenta (tras una revisión aprobada). Se abren con el código de entrega. */
export function ReceivedView() {
  const mode = useMode();
  const [list, setList] = useState<ReceivedSummary[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");
  const [opened, setOpened] = useState<ReceivedDetail | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await getBridge().listReceived();
    if (r.ok) setList(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const view = async (id: number) => {
    const r = await getBridge().getReceived(id);
    if (r.ok) setOpened(r.data);
    else setStatus(`No se ha podido abrir: ${r.error.message}`);
  };

  const download = async (grantId: number, docId: number, title: string) => {
    const r = await getBridge().downloadReceivedDocument(grantId, docId);
    setStatus(r.ok ? (r.data.saved ? `«${title}» guardado en tu equipo.` : "Descarga cancelada.") : `No se ha podido descargar: ${r.error.message}`);
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Paquetes recibidos
      </h1>
      <p className="intro">
        Lo que otras personas prepararon para ti y se te ha entregado tras una revisión aprobada (
        {mode === "demo" ? "en esta demo, una simulación" : "en esta versión, una simulación"}). Para abrir cada paquete
        necesitas el código de entrega que llega a tu correo.
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {list && list.length === 0 && <p className="empty">No has recibido ningún paquete.</p>}
      {list && list.length > 0 && (
        <ul className="items" aria-label="Paquetes recibidos">
          {list.map((g) => (
            <li key={g.id} className="item" data-testid="received">
              <div className="item__main">
                <h2 className="item__name">{g.title}</h2>
                <p className="item__meta">
                  <span>De {g.owner_name}</span>
                  <span>Entregado el {formatDate(g.delivered_at)}</span>
                  <span className={`tag ${g.unlocked ? "tag--persona-aceptada" : "tag--persona-invitada"}`}>{g.unlocked ? "Abierto" : "Cerrado"}</span>
                </p>
                {!g.unlocked && <UnlockForm grant={g} onDone={() => { setStatus(`Has abierto «${g.title}».`); void load(); void view(g.id); }} />}
              </div>
              {g.unlocked && (
                <div className="item__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => void view(g.id)} aria-label={`Ver ${g.title}`}>
                    Ver contenido
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {opened && (
        <div className="card preview" role="region" aria-labelledby="titulo-recibido" data-testid="received-detail">
          <h3 id="titulo-recibido">
            «{opened.title}», de {opened.owner_name}
          </h3>
          <h4>Mensaje</h4>
          {opened.message ? <blockquote className="message">{opened.message}</blockquote> : <p className="muted">Sin mensaje.</p>}
          {opened.secret && <OneTimeSecret grantId={opened.id} secret={opened.secret} onChanged={() => void view(opened.id)} />}
          <h4>Documentos</h4>
          {opened.documents.length ? (
            <ul>
              {opened.documents.map((d) => (
                <li key={d.id}>
                  {d.title} <span className="muted">({d.kind_label})</span>{" "}
                  <button type="button" className="btn btn--link" onClick={() => void download(opened.id, d.id, d.title)} aria-label={`Descargar ${d.title}`}>
                    Descargar
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Ninguno.</p>
          )}
          <h4>Instrucciones</h4>
          {opened.instructions.length ? (
            <ul>
              {opened.instructions.map((i, n) => (
                <li key={n}>
                  <strong>{i.name}</strong> <span className="muted">({i.category_label} · {i.action_label})</span>
                  {i.instructions && <p className="item__text">{i.instructions}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Ninguna.</p>
          )}
          <p className="hint">Estas instrucciones orientan; no sustituyen un testamento ni dan acceso a cuentas de otras personas.</p>
          <div className="actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() =>
                void getBridge()
                  .downloadReceivedGuide(opened.id)
                  .then((r) => setStatus(r.ok ? (r.data.saved ? "Guía guardada: se abre sin conexión con cualquier navegador." : "Guardado cancelado.") : `No se ha podido: ${r.error.message}`))
              }
            >
              Descargar guía (HTML)
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => setOpened(null)}>
              Cerrar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function UnlockForm({ grant, onDone }: { grant: ReceivedSummary; onDone: () => void }) {
  const mode = useMode();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Escribe el código de entrega.");
      return;
    }
    setBusy(true);
    const r = await getBridge().unlockReceived(grant.id, code);
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error.message);
  };
  return (
    <form className="unlock" onSubmit={(e) => void submit(e)} noValidate aria-label={`Abrir ${grant.title}`}>
      <Field label="Código de entrega" required help={mode === "demo" ? "Lo tienes en el correo (en la demo, en el buzón de desarrollo)." : "El código de entrega se envía por correo; esta versión sin correo no lo envía, así que las entregas solo se pueden probar en la demo."} errors={error ? [error] : undefined}>
        {(a) => <input {...a} spellCheck={false} autoComplete="off" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      <button type="submit" className="btn" disabled={busy}>
        {busy ? "Comprobando…" : "Abrir el paquete"}
      </button>
    </form>
  );
}
