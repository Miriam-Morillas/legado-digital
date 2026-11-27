import { useEffect, useState } from "react";

import { useMode } from "./mode";
import { formatDate, getBridge } from "./ui";

export type GuideTarget = "empezar" | "inventario" | "paquetes" | "preparacion" | "personas" | "documentos" | "actividad";

type StepState = "hecho" | "en_curso" | "pendiente";
interface Step {
  title: string;
  why: string;
  state: StepState;
  detail: string;
  target: GuideTarget;
  button: string;
  optional?: boolean;
}

const STATE_LABEL: Record<StepState, string> = { hecho: "Hecho", en_curso: "En curso", pendiente: "Pendiente" };

/**
 * Guía de inicio, arriba de «Mi legado»: la idea del servicio en pocas líneas y los pasos para preparar el plan,
 * cada uno con su estado calculado a partir de los datos reales y un botón que lleva a donde se hace.
 */
export function GuideCard({ onGo }: { onGo: (target: GuideTarget) => void }) {
  const mode = useMode();
  const [fresh, setFresh] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const b = getBridge();
      const [inv, people, docs, pkgs, cont, ready] = await Promise.all([
        b.listInventory({}),
        b.listPeople(),
        b.listDocuments(),
        b.listPackages(),
        b.getContinuity(),
        b.getReadiness(),
      ]);
      if (!alive) return;
      if (!inv.ok || !people.ok || !docs.ok || !pkgs.ok || !cont.ok || !ready.ok) {
        setFailed(true);
        return;
      }
      const accepted = people.data.filter((p) => p.status === "aceptada").length;
      const receivers = people.data.filter((p) => p.can_receive).length;
      const withRecipient = pkgs.data.filter((p) => p.recipient).length;
      const issues = ready.data.issues.length;
      setFresh(inv.data.length === 0 && people.data.length === 0 && pkgs.data.length === 0);
      setSteps([
        {
          title: "Haz tu inventario",
          why: "Cuentas y servicios, y qué hacer con cada uno.",
          state: inv.data.length ? "hecho" : "pendiente",
          detail: inv.data.length ? `${inv.data.length} ${inv.data.length === 1 ? "elemento" : "elementos"}` : "Aún no hay nada",
          target: "inventario",
          button: "Añadir al inventario",
        },
        {
          title: "Elige a tus personas de confianza",
          why: "Quién podría recibir algo. Aceptar no les da acceso.",
          state: accepted ? "hecho" : people.data.length ? "en_curso" : "pendiente",
          detail: people.data.length
            ? `${people.data.length} ${people.data.length === 1 ? "persona" : "personas"}; ${accepted} ${accepted === 1 ? "ha aceptado" : "han aceptado"}`
            : "Aún no hay nadie",
          target: "personas",
          button: "Añadir una persona",
        },
        {
          title: "Sube los documentos importantes",
          why: "Se guardan cifrados en el servidor.",
          state: docs.data.length ? "hecho" : "pendiente",
          detail: docs.data.length ? `${docs.data.length} ${docs.data.length === 1 ? "documento" : "documentos"}` : "Ninguno todavía",
          target: "documentos",
          button: "Subir un archivo",
          optional: true,
        },
        {
          title: "Prepara un paquete para cada persona",
          why: "Un mensaje y lo que recibiría cada persona.",
          state: pkgs.data.length && withRecipient === pkgs.data.length ? "hecho" : pkgs.data.length ? "en_curso" : "pendiente",
          detail: pkgs.data.length
            ? `${pkgs.data.length} ${pkgs.data.length === 1 ? "paquete" : "paquetes"}${withRecipient < pkgs.data.length ? `; ${pkgs.data.length - withRecipient} sin destinatario` : ""}`
            : receivers
              ? "Aún no hay paquetes"
              : "Primero marca a alguien con «Puede recibir paquetes»",
          target: "paquetes",
          button: "Preparar un paquete",
        },
        {
          title: "Confirma de vez en cuando que estás bien",
          why: "Si no respondes, hay avisos y una revisión.",
          state: cont.data.open_case ? "en_curso" : "hecho",
          detail: cont.data.open_case
            ? "Tienes un aviso pendiente: confirma en «Actividad»"
            : `Próxima comprobación: ${formatDate(cont.data.next_check_at)}`,
          target: "actividad",
          button: "Confirmar que estoy bien",
        },
        {
          title: "Repasa la preparación",
          why: "Lo que conviene completar o revisar.",
          state: !inv.data.length ? "pendiente" : issues ? "en_curso" : "hecho",
          detail: !inv.data.length
            ? "Cuando tengas algo en el inventario"
            : issues
              ? `${issues} ${issues === 1 ? "asunto pendiente" : "asuntos pendientes"}`
              : "Nada pendiente",
          target: "preparacion",
          button: "Ver qué falta",
        },
      ]);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null; // la guía es una ayuda: si no carga, no estorba (cada apartado muestra sus propios errores)
  if (!steps) {
    return (
      <section className="card guide" aria-labelledby="titulo-plan" data-testid="guide">
        <h2 id="titulo-plan">Tu plan</h2>
        <p className="muted" role="status">
          Cargando tu plan…
        </p>
      </section>
    );
  }
  const required = steps.filter((s) => !s.optional);
  const done = steps.filter((s) => s.state === "hecho").length;
  const next = required.find((s) => s.state !== "hecho") ?? steps.find((s) => s.state !== "hecho");
  const pct = Math.round((done / steps.length) * 100);
  return (
    <section className="card guide" aria-labelledby="titulo-plan" data-testid="guide">
      <div className="guide__head">
        <div className="guide__summary">
          <h2 id="titulo-plan">Tu plan</h2>
          <p className="guide__count" id="progreso-plan">
            {done} de {steps.length} pasos completados
          </p>
          <div className="progress" role="progressbar" aria-labelledby="progreso-plan" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
            <span className="progress__bar" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {next ? (
          <button type="button" className="btn" onClick={() => onGo(fresh ? "empezar" : next.target)} data-testid="continue-plan">
            {fresh ? "Empezar mi plan" : "Continuar mi plan"}
          </button>
        ) : (
          <p className="guide__complete">Plan completo. Repásalo de vez en cuando.</p>
        )}
      </div>
      {fresh && (
        <p className="guide__welcome" data-testid="welcome">
          Te damos la bienvenida. Ve paso a paso: cada uno lleva unos minutos y puedes dejarlo a medias.
        </p>
      )}
      <ol className="guide__steps">
        {steps.map((s, i) => (
          <li key={s.title} className={`guide__step guide__step--${s.state}`}>
            <span className={`step-state step-state--${s.state}`}>
              <span aria-hidden="true">{s.state === "hecho" ? "✓" : s.state === "en_curso" ? "◐" : "○"}</span> {STATE_LABEL[s.state]}
            </span>
            <div className="guide__text">
              <h3 id={`guia-paso-${i + 1}`}>
                {s.title}
                {s.optional && <span className="tag tag--opcional">Opcional</span>}
              </h3>
              <p className="guide__why">
                {/* Un paso hecho solo necesita su resumen; el porqué se lee mientras está pendiente. */}
                {s.state !== "hecho" && <>{s.why} </>}
                <span className="guide__detail">{s.detail}</span>
              </p>
            </div>
            <button
              type="button"
              className={s.state === "hecho" ? "btn btn--link" : "btn btn--secondary"}
              onClick={() => onGo(s.target)}
              aria-describedby={`guia-paso-${i + 1}`}
            >
              {s.button}
            </button>
          </li>
        ))}
      </ol>
      <details className="guide__how">
        <summary>Cómo funciona</summary>
        <p>
          Dejas preparado, para cada persona de confianza, lo que necesitará y lo que quieres decirle. Mientras confirmes que
          estás bien, nadie recibe nada. Si un día no respondes, hay avisos, una persona revisa el caso y, solo si lo aprueba,
          cada destinatario recibe su paquete
          {mode === "demo" ? " (en esta demo, todo es una simulación con datos ficticios)." : " (en esta versión, la revisión y la entrega son simulaciones)."}
        </p>
      </details>
    </section>
  );
}
