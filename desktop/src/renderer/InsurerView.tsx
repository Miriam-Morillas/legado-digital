import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { ApiError, PolicyInfo } from "../shared/types";
import { ErrorBox, Field, formatDate, getBridge } from "./ui";

/** Representante de aseguradora (M15, M16): solo referencias y estado de activación de su organización. */
export function InsurerView() {
  const [org, setOrg] = useState("");
  const [policies, setPolicies] = useState<PolicyInfo[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [reference, setReference] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<PolicyInfo | null>(null);

  const load = useCallback(async () => {
    const r = await getBridge().listPolicies();
    if (r.ok) {
      setOrg(r.data.organization);
      setPolicies(r.data.policies);
    } else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const r = await getBridge().createPolicy(reference.trim());
    if (r.ok) {
      setCreated(r.data);
      setReference("");
      setFormError(null);
      void load();
    } else setFormError(r.error.fields?.reference?.join(" ") ?? r.error.message);
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Servicios de {org || "tu organización"}
      </h1>
      <p className="intro">Las pólizas de tu organización que incluyen el servicio y si cada una está activada.</p>
      <div className="notice" role="note">
        <p>
          <strong>Qué puedes ver.</strong> Solo la referencia de cada póliza y si el servicio está activado. No tienes acceso
          al legado, los documentos, los mensajes, las personas de confianza ni las exportaciones de los titulares, ni
          puedes aprobar entregas. Es una aseguradora ficticia de la demo.
        </p>
      </div>
      <form className="form card" onSubmit={(e) => void create(e)} noValidate aria-labelledby="titulo-nueva">
        <h2 id="titulo-nueva">Incluir el servicio en una póliza</h2>
        <Field label="Referencia de la póliza" help="Por ejemplo: POL-2026-0042." errors={formError ? [formError] : undefined}>
          {(a) => <input {...a} maxLength={40} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
        <div className="actions">
          <button type="submit" className="btn">
            Crear código de activación
          </button>
        </div>
      </form>
      {created?.activation_code && (
        <div className="notice notice--ok" role="status" data-testid="activation-code">
          <p>
            Código para la póliza {created.reference}: <code>{created.activation_code}</code>. Dáselo a tu cliente; no se
            volverá a mostrar.
          </p>
        </div>
      )}
      <ErrorBox error={error} onRetry={() => void load()} />
      {policies && policies.length === 0 && <p className="empty">Todavía no has creado ninguna referencia.</p>}
      {policies && policies.length > 0 && (
        <ul className="items" aria-label="Pólizas">
          {policies.map((p) => (
            <li key={p.id} className="item" data-testid="policy">
              <div className="item__main">
                <h2 className="item__name">{p.reference}</h2>
                <p className="item__meta">
                  <span className={`tag ${p.activated ? "tag--persona-aceptada" : "tag--persona-sin_invitar"}`}>{p.status_label}</span>
                  <span>Creada el {formatDate(p.created_at)}</span>
                  {p.activated_at && <span>Activada el {formatDate(p.activated_at)}</span>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
