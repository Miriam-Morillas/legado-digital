import { useCallback, useEffect, useState } from "react";

import type { ActivityEvent, ApiError, Continuity } from "../shared/types";
import { useMode } from "./mode";
import { ErrorBox, formatDate, formatDateTime, getBridge } from "./ui";
import { Icon } from "./icons";

const INTERVALS = [7, 30, 90, 180];

const STEPS = [
  ["confirmacion_pendiente", "Confirmación pendiente"],
  ["avisos", "Avisos"],
  ["revision_pendiente", "Revisión pendiente"],
  ["revision_en_curso", "Revisión en curso"],
  ["aprobacion_prueba", "Aprobación de prueba"],
] as const;

/** El servidor devuelve como máximo los 100 movimientos más recientes (core/views.py, MyEventsView). */
const HISTORY_LIMIT = 100;

export function ActivityView() {
  const mode = useMode();
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [cont, setCont] = useState<Continuity | null>(null);
  const [contError, setContError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    setError(null);
    setContError(null);
    const [ev, c] = await Promise.all([getBridge().listActivity(), getBridge().getContinuity()]);
    if (ev.ok) setEvents(ev.data);
    else setError(ev.error);
    if (c.ok) setCont(c.data);
    else setContError(c.error);
  }, []);

  useEffect(() => void load(), [load]);

  const confirm = async () => {
    setBusy(true);
    const r = await getBridge().confirmActivity();
    setBusy(false);
    if (r.ok) {
      setCont(r.data);
      setStatus(
        r.data.cancelled_case
          ? "Gracias. Has confirmado que estás bien y se ha cancelado el proceso en curso: no se entregará nada."
          : `Gracias. Próxima comprobación: ${formatDate(r.data.next_check_at)}.`,
      );
      void load();
    } else setStatus(`No se ha podido confirmar: ${r.error.message}`);
  };

  const changeInterval = async (days: number) => {
    const r = await getBridge().setCheckinInterval(days);
    if (r.ok) {
      setCont(r.data);
      setStatus(`Te lo preguntaremos cada ${days} días. Próxima comprobación: ${formatDate(r.data.next_check_at)}.`);
    } else setStatus(`No se ha podido cambiar: ${r.error.message}`);
  };

  const open = cont?.open_case ?? null;
  const stepIndex = open ? STEPS.findIndex(([s]) => s === open.state) : -1;

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
          <span className="title-icon">
            <Icon name="actividad" size={24} />
          </span>
        Actividad
      </h1>
      <p className="intro">
        Confirma de vez en cuando que estás bien y consulta el historial de lo que se ha hecho en tu cuenta.
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      <ErrorBox error={contError} onRetry={() => void load()} />
      {cont && (
        <div className={`card checkin${open ? " checkin--open" : ""}`} data-testid="checkin">
          <h2>Comprobación de actividad</h2>
          <dl className="details">
            <div>
              <dt>Última confirmación</dt>
              <dd>{formatDateTime(cont.last_confirmed_at)}</dd>
            </div>
            <div>
              <dt>Próxima comprobación</dt>
              <dd>{formatDate(cont.next_check_at)}</dd>
            </div>
            <div>
              <dt>Te lo preguntamos cada</dt>
              <dd>
                <label className="sr-only" htmlFor="plazo">
                  Plazo entre comprobaciones
                </label>
                <select id="plazo" value={cont.interval_days} onChange={(e) => void changeInterval(Number(e.target.value))}>
                  {[...new Set([...INTERVALS, cont.interval_days])].sort((a, b) => a - b).map((d) => (
                    <option key={d} value={d}>
                      {d} días
                    </option>
                  ))}
                </select>
              </dd>
            </div>
          </dl>
          {open && (
            <div className="notice notice--error" role="alert" data-testid="open-case">
              <p>
                <strong>Proceso en curso: {open.state_label}.</strong> No hemos recibido tu confirmación. Si estás bien,
                pulsa el botón: se cancela todo y no se entrega nada.
              </p>
              <ol className="steps" aria-label="Pasos del proceso">
                {STEPS.map(([s, label], i) => (
                  <li key={s} className={i < stepIndex ? "done" : i === stepIndex ? "current" : ""} aria-current={i === stepIndex ? "step" : undefined}>
                    {label}
                  </li>
                ))}
              </ol>
              {open.notices.length > 0 && (
                <p className="muted">
                  {mode === "demo" ? "Avisos enviados (simulados, en el buzón de desarrollo):" : "Avisos registrados (esta versión no envía correos):"}{" "}
                  {open.notices.map((n) => `${n.kind === "recordatorio" ? "recordatorio" : `aviso ${n.seq}`} el ${formatDate(n.created_at)}`).join("; ")}.
                </p>
              )}
            </div>
          )}
          <div className="actions">
            <button type="button" className="btn btn--big" onClick={() => void confirm()} disabled={busy}>
              <Icon name="bien" size={22} />
              {busy ? "Confirmando…" : "Estoy bien · Confirmar actividad"}
            </button>
          </div>
          <p className="hint">
            Si no confirmas, solo se envían avisos y, al final, una persona autorizada revisa el caso. La falta de respuesta
            nunca entrega nada por sí sola. {mode === "demo" ? "Los avisos y la revisión de esta demo son simulaciones." : "En esta versión, la revisión y la entrega son simulaciones."}
          </p>
          {cont.demo_clock && <p className="hint">Reloj de demostración activo: la fecha de la demo es {formatDateTime(cont.now)}.</p>}
        </div>
      )}

      <h2 className="subhead">Historial</h2>
      <p className="intro">Accesos y cambios en tu legado, sin su contenido.</p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {events === null && !error && (
        <p className="muted" role="status">
          Cargando la actividad…
        </p>
      )}
      {events && events.length === 0 && <p className="empty">Todavía no hay actividad registrada.</p>}
      {events && events.length > 0 && (
        <ol className="timeline" aria-label="Historial">
          {events.map((e) => (
            <li key={e.id}>
              <time dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
              <span>{e.label}</span>
            </li>
          ))}
        </ol>
      )}
      {events && events.length >= HISTORY_LIMIT && (
        <p className="muted" data-testid="history-limit">
          Se muestran los {HISTORY_LIMIT} movimientos más recientes. El historial completo está en la exportación de tus datos
          («Servicio y exportación»).
        </p>
      )}
    </section>
  );
}
