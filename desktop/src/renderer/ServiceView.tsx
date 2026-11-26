import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { ApiError, ServiceInfo } from "../shared/types";
import { useMode } from "./mode";
import { ErrorBox, Field, formatDate, getBridge } from "./ui";

/** Modalidad del servicio (M15): particular con pago simulado o incluido en una póliza de aseguradora. */
export function ServiceView() {
  const mode = useMode();
  const [info, setInfo] = useState<ServiceInfo | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [status, setStatus] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await getBridge().getService();
    if (r.ok) setInfo(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const pay = async () => {
    const r = await getBridge().simulatePayment();
    if (r.ok) {
      setInfo(r.data);
      setStatus(`Pago simulado registrado: servicio activo hasta el ${formatDate(r.data.paid_until)}. No se ha cobrado nada.`);
    } else setStatus(`No se ha podido: ${r.error.message}`);
  };

  const [exporting, setExporting] = useState(false);
  const exportData = async () => {
    setExporting(true);
    const r = await getBridge().exportData();
    setExporting(false);
    setStatus(
      r.ok
        ? r.data.saved
          ? "Exportación guardada. El archivo no está cifrado: guárdalo en un lugar seguro y bórralo cuando no lo necesites."
          : "Exportación cancelada."
        : `No se ha podido exportar: ${r.error.message}`,
    );
  };

  const activate = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setCodeError("Escribe el código que te dio tu aseguradora.");
      return;
    }
    const r = await getBridge().activatePolicy(code);
    if (r.ok) {
      setInfo(r.data);
      setCode("");
      setCodeError(null);
      setStatus(`Servicio activado con tu póliza de ${r.data.organization}.`);
    } else setCodeError(r.error.message);
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Servicio y exportación
      </h1>
      <p className="intro">Cómo tienes contratado el servicio (los pagos son simulados) y cómo llevarte una copia de toda tu información.</p>
      <div className="notice" role="note">
        <p>
          <strong>{mode === "demo" ? "Demostración." : "Pagos simulados."}</strong> No hay tarifas reales ni cobros: los pagos son simulados. Si un pago (simulado)
          vence, tu información no se borra; solo cambia el estado.
        </p>
      </div>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {info && (
        <div className="card" data-testid="service">
          <dl className="details">
            <div>
              <dt>Modalidad</dt>
              <dd>{info.modality_label}</dd>
            </div>
            <div>
              <dt>Estado</dt>
              <dd>{info.status_label}</dd>
            </div>
            {info.organization && (
              <div>
                <dt>Aseguradora</dt>
                <dd>
                  {info.organization} · póliza {info.reference}
                </dd>
              </div>
            )}
            {info.paid_until && (
              <div>
                <dt>Pagado hasta</dt>
                <dd>{formatDate(info.paid_until)} (simulado)</dd>
              </div>
            )}
          </dl>
          {info.modality === "aseguradora" && (
            <p className="hint">
              Tu aseguradora solo conoce la referencia de la póliza y si el servicio está activo. No puede ver tu legado,
              tus documentos, tus mensajes ni a tus personas de confianza.
            </p>
          )}
        </div>
      )}
      <div className="card export" data-testid="export">
        <h2>Tus datos son tuyos</h2>
        <p>
          Puedes descargar en cualquier momento un archivo ZIP con tu inventario, tus personas de confianza, tus paquetes y
          mensajes, tu historial y tus documentos originales.
        </p>
        <p className="hint">
          <strong>El archivo no está cifrado.</strong> No incluye contraseñas, claves del servidor ni datos de otras cuentas,
          ni el contenido de las notas de un solo uso.
        </p>
        <div className="actions">
          <button type="button" className="btn btn--secondary" onClick={() => void exportData()} disabled={exporting}>
            {exporting ? "Preparando…" : "Exportar mis datos (ZIP)"}
          </button>
        </div>
        <h3>Si dejas de pagar o el servicio cierra (propuesta, no condiciones definitivas)</h3>
        <ul>
          <li>No se borra nada por un impago: el servicio pasa a «pago pendiente» y tus datos se conservan.</li>
          <li>Antes de cualquier borrado o cierre se avisaría con antelación y podrías exportar todo.</li>
          <li>No se promete conservación indefinida. Son condiciones de prueba, no un contrato.</li>
        </ul>
      </div>
      {info?.modality === "particular" && (
        <>
          <div className="actions">
            <button type="button" className="btn" onClick={() => void pay()}>
              Simular pago anual (sin cobro)
            </button>
          </div>
          <form className="form card" onSubmit={(e) => void activate(e)} noValidate aria-labelledby="titulo-poliza">
            <h2 id="titulo-poliza">¿Lo tienes incluido en tu seguro?</h2>
            <p className="hint">
              Si tu aseguradora incluye el servicio en tu póliza, te habrá dado un código de activación.
            </p>
            <Field label="Código de activación" errors={codeError ? [codeError] : undefined}>
              {(a) => <input {...a} spellCheck={false} autoComplete="off" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}
            </Field>
            <div className="actions">
              <button type="submit" className="btn btn--secondary">
                Activar con mi póliza
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
