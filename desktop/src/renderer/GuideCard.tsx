import { useEffect, useState } from "react";

import { Icon, type IconName } from "./icons";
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
  icon: IconName;
  optional?: boolean;
}

const STATE_LABEL: Record<StepState, string> = { hecho: "Hecho", en_curso: "En curso", pendiente: "Pendiente" };

/**
 * Guía de inicio, arriba de «Mi legado»: la idea del servicio en pocas líneas y los pasos para preparar el plan,
 * cada uno con su estado calculado a partir de los datos reales y un botón que lleva a donde se hace.
 */
export function GuideCard({ onGo, userName }: { onGo: (target: GuideTarget) => void; userName?: string }) {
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
          target: "inventario", icon: "inventario",
          button: "Añadir al inventario",
        },
        {
          title: "Elige a tus personas de confianza",
          why: "Quién podría recibir algo. Aceptar no les da acceso.",
          state: accepted ? "hecho" : people.data.length ? "en_curso" : "pendiente",
          detail: people.data.length
            ? `${people.data.length} ${people.data.length === 1 ? "persona" : "personas"}; ${accepted} ${accepted === 1 ? "ha aceptado" : "han aceptado"}`
            : "Aún no hay nadie",
          target: "personas", icon: "personas",
          button: "Añadir una persona",
        },
        {
          title: "Sube los documentos importantes",
          why: "Se guardan cifrados en el servidor.",
          state: docs.data.length ? "hecho" : "pendiente",
          detail: docs.data.length ? `${docs.data.length} ${docs.data.length === 1 ? "documento" : "documentos"}` : "Ninguno todavía",
          target: "documentos", icon: "documentos",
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
          target: "paquetes", icon: "paquete",
          button: "Preparar un paquete",
        },
        {
          title: "Confirma de vez en cuando que estás bien",
          why: "Si no respondes, hay avisos y una revisión.",
          state: cont.data.open_case ? "en_curso" : "hecho",
          detail: cont.data.open_case
            ? "Tienes un aviso pendiente: confirma en «Actividad»"
            : `Próxima comprobación: ${formatDate(cont.data.next_check_at)}`,
          target: "actividad", icon: "bien",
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
          target: "preparacion", icon: "preparacion",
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
  const left = steps.length - done;
  const first = (userName ?? "").trim().split(/\s+/)[0];
  const lead = fresh
    ? "Te damos la bienvenida. Vamos a preparar tu legado paso a paso: cada paso lleva unos minutos y puedes dejarlo a medias."
    : next
      ? `Tu plan avanza. ${left === 1 ? "Te queda un paso" : `Te quedan ${left} pasos`}: lo siguiente es «${next.title.toLowerCase()}».`
      : "Tu plan está completo. Repásalo de vez en cuando para que siga al día.";
  return (
    <section className="card guide" aria-labelledby="eyebrow-plan titulo-plan" data-testid="guide">
      <div className="guide__hero">
        <div className="guide__hello">
          <p className="guide__eyebrow" id="eyebrow-plan">
            Tu plan
          </p>
          <h2 id="titulo-plan">{first ? `Hola, ${first}` : "Hola"}</h2>
          <p className="guide__lead" data-testid={fresh ? "welcome" : undefined}>
            {lead}
          </p>
          {next ? (
            <button type="button" className="btn btn--big" onClick={() => onGo(fresh ? "empezar" : next.target)} data-testid="continue-plan">
              {fresh ? "Empezar mi plan" : "Continuar mi plan"}
              <Icon name="seguir" />
            </button>
          ) : (
            <p className="guide__complete">
              <Icon name="hecho" /> Plan completo
            </p>
          )}
        </div>
        <div className="guide__meter">
          <ProgressRing done={done} total={steps.length} />
          <p className="guide__count" id="progreso-plan">
            {done} de {steps.length} pasos completados
          </p>
        </div>
        <Journal />
      </div>
      <ol className="guide__steps">
        {steps.map((s, i) => (
          <li key={s.title} className={`guide__step guide__step--${s.state}`}>
            <span className="guide__badge" aria-hidden="true">
              <Icon name={s.icon} size={22} />
              {s.state === "hecho" && (
                <span className="guide__tick">
                  <Icon name="hecho" size={12} />
                </span>
              )}
            </span>
            <div className="guide__text">
              <h3 id={`guia-paso-${i + 1}`}>
                {s.title}
                {s.optional && <span className="tag tag--opcional">Opcional</span>}
              </h3>
              <p className="guide__why">
                <span className={`step-state step-state--${s.state}`}>{STATE_LABEL[s.state]}</span>
                {/* Un paso hecho solo necesita su resumen; el porqué se lee mientras está pendiente. */}
                {s.state !== "hecho" && <> · {s.why}</>} · <span className="guide__detail">{s.detail}</span>
              </p>
            </div>
            <button
              type="button"
              className={s.state === "hecho" ? "btn btn--link" : "btn btn--secondary"}
              onClick={() => onGo(s.target)}
              aria-describedby={`guia-paso-${i + 1}`}
            >
              {s.state !== "hecho" && <Icon name={s.icon} size={18} />}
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

/** Anillo de progreso. El número accesible va en el propio progressbar; el texto «N de M» queda debajo. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" role="progressbar" aria-labelledby="progreso-plan" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} de ${total} pasos`}>
      <svg viewBox="0 0 80 80" width="92" height="92" aria-hidden="true">
        <circle cx="40" cy="40" r={r} className="ring__track" />
        <circle cx="40" cy="40" r={r} className="ring__bar" strokeDasharray={c} strokeDashoffset={c * (1 - done / total)} />
      </svg>
      <span className="ring__label" aria-hidden="true">
        {done}/{total}
      </span>
    </div>
  );
}

/** Ilustración decorativa: el diario con cierre del logo, abierto, con un sobre y una llave. Solo colores de la marca. */
export function Journal({ className = "guide__art" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 150" aria-hidden="true" focusable="false">
      <ellipse cx="104" cy="138" rx="78" ry="8" fill="var(--c-borde)" opacity="0.7" />
      <path d="M30 34c22-8 46-8 70 2v96c-24-10-48-10-70-2Z" fill="var(--c-superficie)" stroke="var(--c-borde)" strokeWidth="2" />
      <path d="M170 34c-22-8-46-8-70 2v96c24-10 48-10 70-2Z" fill="var(--c-superficie)" stroke="var(--c-borde)" strokeWidth="2" />
      <path d="M100 36v96" stroke="var(--c-azul-claro)" strokeWidth="3" />
      <g stroke="var(--c-azul-claro)" strokeWidth="3" strokeLinecap="round">
        <path d="M44 56h40M44 68h34M44 80h38M44 92h26" />
        <path d="M116 56h38M116 68h30" />
      </g>
      <path d="M135 96c-7-5-11-8.6-11-12.6 0-3.2 2.6-5.4 5.4-5.4 2.3 0 4.3 1.2 5.6 3.1 1.3-1.9 3.3-3.1 5.6-3.1 2.8 0 5.4 2.2 5.4 5.4 0 4-4 7.6-11 12.6Z" fill="var(--c-terracota-claro)" />
      <g transform="rotate(-10 52 24)">
        <rect x="34" y="12" width="44" height="30" rx="4" fill="var(--c-azul)" />
        <path d="M35 14l21 15 21-15" fill="none" stroke="var(--c-azul-claro)" strokeWidth="2.5" strokeLinejoin="round" />
      </g>
      <g transform="rotate(18 168 112)" stroke="var(--c-terracota)" strokeWidth="4" strokeLinecap="round" fill="none">
        <circle cx="156" cy="112" r="8" />
        <path d="M164 112h20M178 112v6M184 112v4" />
      </g>
    </svg>
  );
}
