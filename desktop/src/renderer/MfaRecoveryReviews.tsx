import { useCallback, useEffect, useState } from "react";

import type { ApiError, MfaRecoveryItem } from "../shared/types";
import { ErrorBox, formatDate, getBridge } from "./ui";

/**
 * Para revisoras: recuperaciones asistidas de la verificación en dos pasos. Solo se ven datos mínimos (nombre y fechas)
 * y solo se puede aprobar cuando ha terminado la espera obligatoria. La comprobación de identidad es una simulación.
 */
export function MfaRecoveryReviews() {
  const [items, setItems] = useState<MfaRecoveryItem[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");
  const [deciding, setDeciding] = useState<{ item: MfaRecoveryItem; approve: boolean } | null>(null);
  const [evidence, setEvidence] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await getBridge().listMfaRecoveries();
    if (r.ok) {
      setItems(r.data);
      setError(null);
    } else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const decide = async () => {
    if (!deciding) return;
    if (evidence.trim().length < 10) {
      setFormError("Describe la comprobación ficticia (al menos 10 caracteres).");
      return;
    }
    const r = await getBridge().decideMfaRecovery(deciding.item.id, deciding.approve, evidence);
    if (r.ok) {
      setStatus(
        deciding.approve
          ? `Recuperación de ${deciding.item.display_name} aprobada (simulación): se ha desactivado su verificación en dos pasos.`
          : `Recuperación de ${deciding.item.display_name} no aprobada.`,
      );
      setDeciding(null);
      setEvidence("");
      setFormError(null);
      void load();
    } else setFormError(r.error.fields?.evidence?.join(" ") ?? r.error.message);
  };

  return (
    <section className="mfa-reviews" aria-labelledby="titulo-recuperaciones" data-testid="mfa-recoveries">
      <h2 id="titulo-recuperaciones">Recuperaciones de la verificación en dos pasos</h2>
      <p className="intro">
        Personas que han perdido el móvil y los códigos de respaldo. Pasada la espera de seguridad, comprueba su identidad y
        decide. En esta demo, la comprobación es una simulación con evidencia ficticia.
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {items && items.length === 0 && <p className="empty">No hay solicitudes pendientes.</p>}
      {items && items.length > 0 && (
        <ul className="items">
          {items.map((item) => (
            <li key={item.id} className="item" data-testid="mfa-recovery">
              <div className="item__main">
                <h3 className="item__name">{item.display_name}</h3>
                <p className="item__date">
                  Pedida el {formatDate(item.created_at)}.{" "}
                  {item.ready ? <strong>Ya se puede decidir.</strong> : <>Se podrá decidir a partir del {formatDate(item.available_at)}.</>}
                </p>
              </div>
              <div className="item__actions">
                <button type="button" className="btn btn--secondary" disabled={!item.ready} onClick={() => setDeciding({ item, approve: true })}>
                  Aprobar (simulación)<span className="sr-only"> la recuperación de {item.display_name}</span>
                </button>
                <button type="button" className="btn btn--danger-quiet" onClick={() => setDeciding({ item, approve: false })}>
                  No aprobar<span className="sr-only"> la recuperación de {item.display_name}</span>
                </button>
              </div>
              {deciding?.item.id === item.id && (
                <form
                  className="form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void decide();
                  }}
                  aria-label={deciding.approve ? `Aprobar la recuperación de ${item.display_name}` : `No aprobar la recuperación de ${item.display_name}`}
                >
                  <div className={`field${formError ? " field--error" : ""}`}>
                    <label htmlFor={`evidencia-${item.id}`}>Evidencia ficticia de la comprobación</label>
                    <p className="field__help" id={`evidencia-ayuda-${item.id}`}>
                      Es una simulación: no escribas datos reales de identidad (DNI, direcciones, teléfonos).
                    </p>
                    <textarea
                      id={`evidencia-${item.id}`}
                      rows={2}
                      maxLength={2000}
                      autoFocus
                      aria-describedby={`evidencia-ayuda-${item.id}${formError ? ` evidencia-error-${item.id}` : ""}`}
                      aria-invalid={formError ? true : undefined}
                      value={evidence}
                      onChange={(e) => setEvidence(e.target.value)}
                    />
                    {formError && (
                      <p className="field__errors" id={`evidencia-error-${item.id}`} role="alert">
                        {formError}
                      </p>
                    )}
                  </div>
                  <div className="actions">
                    <button type="submit" className={deciding.approve ? "btn" : "btn btn--danger"}>
                      {deciding.approve ? "Registrar y aprobar" : "Registrar y no aprobar"}
                    </button>
                    <button type="button" className="btn btn--link" onClick={() => setDeciding(null)}>
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
