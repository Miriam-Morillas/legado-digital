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
          why: "Cuentas, servicios y bienes digitales, con lo que quieres que se haga con cada uno.",
          state: inv.data.length ? "hecho" : "pendiente",
          detail: inv.data.length ? `${inv.data.length} ${inv.data.length === 1 ? "elemento" : "elementos"}` : "Aún no hay nada",
          target: "inventario",
          button: "Ir al inventario",
        },
        {
          title: "Elige a tus personas de confianza",
          why: "Quién podría recibir algo. Aceptar la invitación no les da acceso a nada.",
          state: accepted ? "hecho" : people.data.length ? "en_curso" : "pendiente",
          detail: people.data.length
            ? `${people.data.length} ${people.data.length === 1 ? "persona" : "personas"}; ${accepted} ${accepted === 1 ? "ha aceptado" : "han aceptado"}`
            : "Aún no hay nadie",
          target: "personas",
          button: "Ir a personas",
        },
        {
          title: "Sube los documentos importantes",
          why: "Se guardan cifrados en el servidor. Solo si los necesitas.",
          state: docs.data.length ? "hecho" : "pendiente",
          detail: docs.data.length ? `${docs.data.length} ${docs.data.length === 1 ? "documento" : "documentos"}` : "Ninguno todavía",
          target: "documentos",
          button: "Ir a documentos",
          optional: true,
        },
        {
          title: "Prepara un paquete para cada persona",
          why: "Un mensaje y lo que recibiría cada una. Para contraseñas, una nota de un solo uso.",
          state: pkgs.data.length && withRecipient === pkgs.data.length ? "hecho" : pkgs.data.length ? "en_curso" : "pendiente",
          detail: pkgs.data.length
            ? `${pkgs.data.length} ${pkgs.data.length === 1 ? "paquete" : "paquetes"}${withRecipient < pkgs.data.length ? `; ${pkgs.data.length - withRecipient} sin destinatario` : ""}`
            : receivers
              ? "Aún no hay paquetes"
              : "Primero marca a alguien con «Puede recibir paquetes»",
          target: "paquetes",
          button: "Ir a paquetes",
        },
        {
          title: "Confirma de vez en cuando que estás bien",
          why: "Si no respondes, llegan avisos y después una persona revisa. La inactividad sola nunca entrega nada.",
          state: cont.data.open_case ? "en_curso" : "hecho",
          detail: cont.data.open_case
            ? "Tienes un aviso pendiente: confirma en «Actividad»"
            : `Próxima comprobación: ${formatDate(cont.data.next_check_at)}`,
          target: "actividad",
          button: "Ir a actividad",
        },
        {
          title: "Repasa la preparación",
          why: "Una lista de lo que conviene completar para que tu plan se entienda.",
          state: !inv.data.length ? "pendiente" : issues ? "en_curso" : "hecho",
          detail: !inv.data.length
            ? "Cuando tengas algo en el inventario"
            : issues
              ? `${issues} ${issues === 1 ? "asunto pendiente" : "asuntos pendientes"}`
              : "Nada pendiente",
          target: "preparacion",
          button: "Ver la preparación",
        },
      ]);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null; // la guía es una ayuda: si no carga, no estorba (cada apartado muestra sus propios errores)
  const done = steps?.filter((s) => s.state === "hecho").length ?? 0;
  return (
    <details className="card guide" open={steps ? done < steps.length : true} data-testid="guide">
      <summary>
        <span className="guide__title">Tu plan, paso a paso</span>
        {steps && (
          <span className="guide__progress">
            {done} de {steps.length} hechos
          </span>
        )}
      </summary>
      {fresh && (
        <div className="guide__welcome" data-testid="welcome">
          <p>
            <strong>Te damos la bienvenida.</strong> Aquí vas a dejar preparado, con calma, lo que tus personas de confianza
            necesitarían saber. Ve paso a paso: cada uno lleva unos minutos y puedes dejarlo a medias.
          </p>
          <button type="button" className="btn" onClick={() => onGo("empezar")}>
            Empezar: añadir lo primero a mi inventario
          </button>
        </div>
      )}
      <p className="guide__idea">
        La idea: dejas preparado, para cada persona de confianza, lo que necesitará y lo que quieres decirle. Mientras
        confirmes que estás bien, nadie recibe nada. Si un día no respondes, hay avisos, una persona revisa el caso y,
        solo si lo aprueba, cada destinatario recibe su paquete
        {mode === "demo" ? " (en esta demo, todo es una simulación con datos ficticios)." : " (en esta versión, la revisión y la entrega son simulaciones)."}
      </p>
      {!steps ? (
        <p className="muted" role="status">
          Cargando tu plan…
        </p>
      ) : (
        <ol className="guide__steps">
          {steps.map((s, i) => (
            <li key={s.title} className={`guide__step guide__step--${s.state}`}>
              <div className="guide__text">
                <strong id={`guia-paso-${i + 1}`}>
                  {i + 1}. {s.title}
                  {s.optional && <span className="muted"> (opcional)</span>}
                </strong>
                <span className="guide__why">{s.why}</span>
                <span className="guide__detail">
                  <span className={`tag tag--guia-${s.state}`}>{STATE_LABEL[s.state]}</span> {s.detail}
                </span>
              </div>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => onGo(s.target)}
                aria-label={`Abrir el paso ${i + 1}`}
                aria-describedby={`guia-paso-${i + 1}`}
                title={s.button}
              >
                Abrir
              </button>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
