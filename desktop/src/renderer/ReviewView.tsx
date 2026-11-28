import { useCallback, useEffect, useState } from "react";

import type { ApiError, ReviewCase } from "../shared/types";
import { MfaRecoveryReviews } from "./MfaRecoveryReviews";
import { ErrorBox, Field, formatDate, getBridge } from "./ui";

/** Cuenta de revisión: solo datos mínimos de cada caso; nunca inventario, documentos ni mensajes. */
export function ReviewView() {
  const [cases, setCases] = useState<ReviewCase[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");
  const [approving, setApproving] = useState<ReviewCase | null>(null);
  const [rejecting, setRejecting] = useState<ReviewCase | null>(null);
  const [evidence, setEvidence] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await getBridge().listReviewCases();
    if (r.ok) setCases(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => ReturnType<ReturnType<typeof getBridge>["takeCase"]>, done: string) => {
    const r = await fn();
    setStatus(r.ok ? done : `No se ha podido: ${r.error.message}`);
    setApproving(null);
    setRejecting(null);
    void load();
  };

  const submitApproval = async (c: ReviewCase) => {
    if (evidence.trim().length < 10) {
      setFormError("Describe la evidencia ficticia (al menos 10 caracteres).");
      return;
    }
    setFormError(null);
    await act(() => getBridge().approveCase(c.id, evidence), `Caso de ${c.owner_name} aprobado (simulación). La entrega de prueba se hará tras la espera de la demo.`);
    setEvidence("");
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Casos de revisión
      </h1>
      <p className="intro">
        Casos en los que el titular no ha confirmado su actividad tras los avisos. Solo ves los datos mínimos: no tienes
        acceso a su legado, documentos ni mensajes.
      </p>
      <div className="notice" role="note">
        <p>
          <strong>Simulación.</strong> Aprobar aquí no verifica ningún fallecimiento real. La evidencia que registres es
          ficticia y queda marcada como simulación.
        </p>
      </div>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {cases && cases.length === 0 && <p className="empty">No hay casos pendientes de revisión.</p>}
      {cases && cases.length > 0 && (
        <ul className="items" aria-label="Casos">
          {cases.map((c) => (
            <li key={c.id} className="item" data-testid="review-case">
              <div className="item__main">
                <h2 className="item__name">{c.owner_name}</h2>
                <p className="item__meta">
                  <span className="tag tag--persona-invitada">{c.state_label}</span>
                  <span>Abierto el {formatDate(c.opened_at)}</span>
                  <span>{c.notices_sent === 1 ? "1 aviso enviado" : `${c.notices_sent} avisos enviados`}</span>
                  {c.last_confirmed_at && <span>Última confirmación: {formatDate(c.last_confirmed_at)}</span>}
                </p>
                {c.evidence && <p className="item__hint">{c.evidence}</p>}
              </div>
              <div className="item__actions">
                {c.state === "revision_pendiente" && (
                  <button type="button" className="btn btn--secondary" onClick={() => void act(() => getBridge().takeCase(c.id), `Has tomado el caso de ${c.owner_name}.`)}>
                    Tomar el caso
                  </button>
                )}
                {c.state === "revision_en_curso" && c.mine && (
                  <>
                    <button type="button" className="btn btn--secondary" onClick={() => { setApproving(c); setRejecting(null); }}>
                      Aprobar (simulación)
                    </button>
                    <button type="button" className="btn btn--secondary" onClick={() => { setRejecting(c); setApproving(null); }}>
                      Rechazar
                    </button>
                  </>
                )}
              </div>
              {approving?.id === c.id && (
                <form className="confirm" onSubmit={(e) => { e.preventDefault(); void submitApproval(c); }} aria-label={`Aprobar el caso de ${c.owner_name}`}>
                  <Field label="Evidencia ficticia" required help="Por ejemplo: «Certificado ficticio n.º 123 revisado»." errors={formError ? [formError] : undefined}>
                    {(a) => <textarea {...a} rows={2} maxLength={2000} value={evidence} onChange={(e) => setEvidence(e.target.value)} />}
                  </Field>
                  <button type="submit" className="btn">
                    Registrar y aprobar
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setApproving(null)}>
                    Cancelar
                  </button>
                </form>
              )}
              {rejecting?.id === c.id && (
                <div className="confirm" role="group" aria-label={`Rechazar el caso de ${c.owner_name}`}>
                  <p>¿Rechazar el caso? Se cierra sin entregar nada.</p>
                  <button type="button" className="btn btn--danger" onClick={() => void act(() => getBridge().rejectCase(c.id), `Caso de ${c.owner_name} rechazado.`)}>
                    Sí, rechazar
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setRejecting(null)}>
                    Cancelar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <MfaRecoveryReviews />
    </section>
  );
}
