import { useCallback, useEffect, useState } from "react";

import type { ApiError, ReadinessIssue } from "../shared/types";
import { ErrorBox, getBridge } from "./ui";

const RULE_LABELS: Record<ReadinessIssue["rule"], string> = {
  elemento_incompleto: "Elemento incompleto",
  revision_antigua: "Revisión pendiente",
  paquete_sin_destinatario: "Paquete sin destinatario",
  destinatario_sin_aceptar: "Invitación sin aceptar",
};

/** D02: asuntos pendientes del plan, calculados con reglas fijas. No cambia nada de la entrega. */
export function ReadinessView() {
  const [issues, setIssues] = useState<ReadinessIssue[] | null>(null);
  const [days, setDays] = useState(180);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    setError(null);
    const r = await getBridge().getReadiness();
    if (r.ok) {
      setIssues(r.data.issues);
      setDays(r.data.review_days);
    } else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const guide = async () => {
    const r = await getBridge().downloadGuide();
    setStatus(r.ok ? (r.data.saved ? "Guía guardada. Se abre con cualquier navegador, sin conexión. Contiene datos personales: guárdala en un lugar seguro." : "Guardado cancelado.") : `No se ha podido generar: ${r.error.message}`);
  };

  return (
    <section aria-labelledby="titulo-preparacion">
      <h1 id="titulo-preparacion" tabIndex={-1}>
        Preparación del plan
      </h1>
      <p className="intro">
        Lo que convendría completar para que tu plan se entienda bien. Se calcula con reglas fijas sobre tus datos (por
        ejemplo, instrucciones sin revisar en {days} días). No es una puntuación ni una valoración jurídica.
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={() => void load()}>
          Volver a comprobar
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => void guide()}>
          Descargar guía portable (HTML)
        </button>
      </div>
      <ErrorBox error={error} onRetry={() => void load()} />
      {issues && issues.length === 0 && (
        <div className="empty" data-testid="readiness-ok">
          <p>
            <strong>No hay asuntos pendientes.</strong> Revisa tu plan de vez en cuando.
          </p>
        </div>
      )}
      {issues && issues.length > 0 && (
        <ul className="items" aria-label="Asuntos pendientes">
          {issues.map((i, n) => (
            <li key={n} className="item" data-testid="readiness-issue">
              <div className="item__main">
                <p className="item__meta">
                  <span className="tag tag--persona-rechazada">{RULE_LABELS[i.rule]}</span>
                </p>
                <p className="item__text">{i.message}</p>
                <p className="item__hint">Qué hacer: {i.action}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
