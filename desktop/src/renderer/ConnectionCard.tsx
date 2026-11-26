import type { BackendStatus } from "../shared/types";

export type ConnectionView = { phase: "checking"; previous?: BackendStatus } | { phase: "done"; status: BackendStatus; at: Date };

export const ERROR_TITLES: Record<Exclude<BackendStatus["kind"], "ok">, string> = {
  invalid_config: "La dirección del servidor no es válida",
  unreachable: "No hay conexión con el servidor",
  timeout: "El servidor no responde",
  degraded: "El servidor no puede acceder a sus datos",
  incompatible: "El servidor no es compatible",
  http_error: "El servidor ha devuelto un error",
};

/** Pantalla completa cuando todavía no hay conexión con el backend. */
export function ConnectionCard({ view, onRetry }: { view: ConnectionView; onRetry: () => void }) {
  const status = view.phase === "done" ? view.status : view.previous;
  const checking = view.phase === "checking";

  return (
    <section className={`card card--${!status || (status.kind !== "ok" && status.starting) ? "checking" : status.kind}`} aria-labelledby="estado-titulo" aria-busy={checking}>
      <div role="status" aria-live="polite" data-testid="backend-status" data-kind={checking && !status ? "checking" : status?.kind}>
        {!status || status.kind === "ok" ? (
          <h2 id="estado-titulo">Comprobando la conexión…</h2>
        ) : (
          <>
            <h2 id="estado-titulo">{status.starting ? "Arrancando el servidor…" : ERROR_TITLES[status.kind]}</h2>
            <p>{status.message}</p>
            {!status.starting && (
              <p className="hint">
                Tus datos no se han modificado. Cuando el servidor vuelva a estar disponible, la app se reconectará sola en
                unos segundos, o puedes reintentarlo ahora.
              </p>
            )}
          </>
        )}
      </div>
      <div className="actions">
        <button type="button" className="btn" onClick={onRetry} disabled={checking}>
          {checking ? "Comprobando…" : "Reintentar ahora"}
        </button>
        {view.phase === "done" && <span className="muted">Última comprobación: {view.at.toLocaleTimeString("es-ES")}</span>}
      </div>
    </section>
  );
}

/** Indicador compacto en la cabecera cuando ya hay conexión (o se ha perdido con la sesión abierta). */
export function ConnectionBadge({ view, onRetry }: { view: ConnectionView; onRetry: () => void }) {
  const status = view.phase === "done" ? view.status : view.previous;
  const ok = status?.kind === "ok";
  return (
    <div className="conn" role="status" aria-live="polite" data-testid="backend-status" data-kind={status?.kind ?? "checking"}>
      <span className={`conn__dot conn__dot--${ok ? "ok" : "bad"}`} aria-hidden="true" />
      <span
        className="conn__text"
        title={ok ? "La app puede guardar y leer tu información en el servidor de Legado Digital." : undefined}
      >
        {!status ? "Comprobando…" : status.kind === "ok" ? "Conectado" : status.starting ? "Arrancando…" : ERROR_TITLES[status.kind]}
        {ok && <span className="sr-only"> al servidor: la app puede guardar y leer tu información</span>}
      </span>
      <button
        type="button"
        className="btn btn--link"
        onClick={onRetry}
        disabled={view.phase === "checking"}
        title="Comprueba ahora si el servidor responde. La app también lo comprueba sola cada pocos segundos."
      >
        Comprobar ahora
      </button>
    </div>
  );
}
