import { useCallback, useEffect, useState } from "react";

import type { AlertSource, ApiError, SecurityAlert } from "../shared/types";
import { ErrorBox, formatDate, formatDateTime, getBridge } from "./ui";

type Filter = "todos" | AlertSource["id"];

/**
 * Avisos públicos de INCIBE (SPEC §11 quater, E02). Se muestran con su autoría y enlace, con el estado de la última
 * lectura y, si un aviso nombra algo de tu inventario, «relevancia posible». Nunca afirma que tu equipo esté afectado.
 */
const FILTER_KEY = "legado.avisos.filtro";

/** En «Todos», primero los avisos para la ciudadanía (los que más interesan a una persona) y, dentro, los más recientes. */
function ordered(alerts: SecurityAlert[]): SecurityAlert[] {
  return [...alerts].sort((a, b) => (a.source === b.source ? b.published_at.localeCompare(a.published_at) : a.source === "ciudadania" ? -1 : 1));
}

export function AlertsView() {
  const [data, setData] = useState<{ sources: AlertSource[]; alerts: SecurityAlert[] } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [filter, setFilterState] = useState<Filter>(() => {
    try {
      const saved = window.localStorage.getItem(FILTER_KEY);
      return saved === "ciudadania" || saved === "cert" ? saved : "todos";
    } catch {
      return "todos";
    }
  });
  const setFilter = (f: Filter) => {
    setFilterState(f);
    try {
      window.localStorage.setItem(FILTER_KEY, f);
    } catch {
      /* sin almacenamiento: el filtro vale solo para esta vez */
    }
  };
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    const r = await getBridge().listAlerts(filter === "todos" ? undefined : filter);
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else setError(r.error);
  }, [filter]);
  useEffect(() => void load(), [load]);

  const sync = async () => {
    setSyncing(true);
    setStatus("Consultando los canales oficiales de INCIBE…");
    const r = await getBridge().syncAlerts();
    setSyncing(false);
    if (!r.ok) {
      setStatus(`No se ha podido actualizar: ${r.error.message}`);
      return;
    }
    const failed = r.data.sources.filter((s) => s.last_error);
    setStatus(failed.length ? `Actualizado con avisos: ${failed.map((s) => `${s.label}: ${s.last_error}`).join(" ")}` : "Avisos actualizados.");
    await load();
  };

  const relevant = data?.alerts.filter((a) => a.relevance.length).length ?? 0;
  return (
    <section aria-labelledby="titulo-seccion">
      <div className="section-head">
        <h1 id="titulo-seccion" tabIndex={-1}>
          Avisos de seguridad
        </h1>
        <button type="button" className="btn btn--secondary" onClick={() => void sync()} disabled={syncing}>
          {syncing ? "Actualizando…" : "Actualizar ahora"}
        </button>
      </div>
      <p className="intro">
        Avisos públicos del Instituto Nacional de Ciberseguridad (INCIBE), leídos de sus canales oficiales. Son de INCIBE:
        aquí solo ves un extracto y el enlace al aviso completo. La app solo se conecta a INCIBE cuando pulsas «Actualizar ahora», y no envía ningún dato tuyo.
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />

      {data && (
        <ul className="alert-sources" aria-label="Estado de los canales">
          {data.sources.map((s) => (
            <li key={s.id} data-testid="alert-source">
              <strong>{s.label}</strong>{" "}
              {s.last_success_at ? (
                <span className={s.stale ? "notice-inline notice-inline--warn" : "muted"}>
                  Última lectura correcta: {formatDateTime(s.last_success_at)}
                  {s.stale && " (puede no estar al día)"}
                </span>
              ) : (
                <span className="notice-inline notice-inline--warn">Aún no se ha leído</span>
              )}
              {s.last_error && <span className="notice-inline notice-inline--error"> Último intento fallido: {s.last_error}</span>}
            </li>
          ))}
        </ul>
      )}

      <nav className="tabs tabs--section" aria-label="Filtrar avisos">
        {(
          [
            ["todos", "Todos"],
            ["ciudadania", "Para la ciudadanía"],
            ["cert", "Técnicos (INCIBE-CERT)"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className="tab" aria-current={filter === id ? "page" : undefined} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </nav>

      {data === null && !error && (
        <p className="muted" role="status">
          Cargando avisos…
        </p>
      )}
      {data && relevant > 0 && (
        <div className="notice" role="note">
          <p>
            <strong>
              {relevant} {relevant === 1 ? "aviso menciona" : "avisos mencionan"} algo de tu inventario.
            </strong>{" "}
            Es una coincidencia de nombres (relevancia posible): léelo para saber si te afecta.
          </p>
        </div>
      )}
      {data && data.alerts.length === 0 && (
        <div className="empty">
          <p>
            <strong>No hay avisos guardados.</strong>
          </p>
          <p>Pulsa «Actualizar ahora» para leerlos de INCIBE (el servidor necesita conexión a internet).</p>
        </div>
      )}
      {data && data.alerts.length > 0 && (
        <ul className="items" aria-label="Avisos">
          {ordered(data.alerts).map((a) => (
            <li key={a.id} className="item alert" data-testid="security-alert">
              <div className="item__main">
                <h2 className="item__name">{a.title}</h2>
                <p className="item__meta">
                  <span>{a.source_label}</span>
                  <span>{formatDate(a.published_at)}</span>
                  {a.relevance.length > 0 && (
                    <span className="tag tag--relevancia">Relevancia posible: {a.relevance.map((r) => `«${r.item_name}»`).join(", ")}</span>
                  )}
                </p>
                {a.affected && (
                  <p>
                    <strong>A quién afecta:</strong> {a.affected}
                  </p>
                )}
                {a.solution && (
                  <div className="alert__todo">
                    <strong>Qué hacer</strong>
                    <p>{a.solution}</p>
                  </div>
                )}
                <p className="alert__foot">
                  <a href={a.link} target="_blank" rel="noopener noreferrer">
                    Leer el aviso completo en incibe.es
                    <span className="sr-only"> (se abre en tu navegador): {a.title}</span>
                  </a>
                  {a.identifier && <span className="muted"> · Referencia {a.identifier}</span>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
