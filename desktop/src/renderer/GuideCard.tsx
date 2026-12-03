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
  facts: string[]; // resumen real del avance, visible al desplegar el paso
  target: GuideTarget;
  button: string;
  icon: IconName;
  optional?: boolean;
}
interface Summary {
  items: number;
  people: number;
  accepted: number;
  documents: number;
  packages: number;
  nextCheck: string | null;
  openCase: boolean;
}

const STATE_LABEL: Record<StepState, string> = { hecho: "Hecho", en_curso: "En curso", pendiente: "Pendiente" };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} y ${names.length - 3} más` : names.join(", "));

/**
 * Portada de «Mi legado»: saludo breve con el progreso real y una sola acción principal; debajo, el recorrido del plan
 * (la línea del cuaderno une los pasos) y una columna de resumen. Todo sale de los datos reales: nada se marca como
 * hecho por pulsar un botón, solo al guardar en su apartado.
 */
export function GuideCard({ onGo, userName }: { onGo: (target: GuideTarget) => void; userName?: string }) {
  const mode = useMode();
  const [fresh, setFresh] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [open, setOpen] = useState<number | null>(null);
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
      const issues = ready.data.issues;
      setFresh(inv.data.length === 0 && people.data.length === 0 && pkgs.data.length === 0);
      setSummary({
        items: inv.data.length,
        people: people.data.length,
        accepted,
        documents: docs.data.length,
        packages: pkgs.data.length,
        nextCheck: cont.data.open_case ? null : cont.data.next_check_at,
        openCase: Boolean(cont.data.open_case),
      });
      const list: Step[] = [
        {
          title: "Haz tu inventario",
          why: "Cuentas y servicios, y qué hacer con cada uno.",
          state: inv.data.length ? "hecho" : "pendiente",
          detail: inv.data.length ? plural(inv.data.length, "elemento", "elementos") : "Aún no hay nada",
          facts: inv.data.length ? [`Anotado: ${listed(inv.data.map((i) => i.name))}.`] : ["Empieza por el correo y el móvil: suelen dar acceso a lo demás."],
          target: "inventario",
          icon: "inventario",
          button: "Añadir al inventario",
        },
        {
          title: "Elige a tus personas de confianza",
          why: "Quién podría recibir algo. Aceptar no les da acceso.",
          state: accepted ? "hecho" : people.data.length ? "en_curso" : "pendiente",
          detail: people.data.length
            ? `${plural(people.data.length, "persona", "personas")}; ${accepted} ${accepted === 1 ? "ha aceptado" : "han aceptado"}`
            : "Aún no hay nadie",
          facts: people.data.length
            ? people.data.slice(0, 4).map((p) => `${p.name}: ${p.status_label.toLowerCase()}${p.can_receive ? ", puede recibir paquetes" : ""}.`)
            : ["Invita a alguien con quien hablarías de esto. Recibe un código y acepta desde su propia cuenta."],
          target: "personas",
          icon: "personas",
          button: "Añadir una persona",
        },
        {
          title: "Sube los documentos importantes",
          why: "Se guardan cifrados en el servidor.",
          state: docs.data.length ? "hecho" : "pendiente",
          detail: docs.data.length ? plural(docs.data.length, "documento", "documentos") : "Ninguno todavía",
          facts: docs.data.length ? [`Guardado: ${listed(docs.data.map((d) => d.title))}.`] : ["Es opcional. Por ejemplo, una carta o una copia de tus instrucciones."],
          target: "documentos",
          icon: "documentos",
          button: "Subir un archivo",
          optional: true,
        },
        {
          title: "Prepara un paquete para cada persona",
          why: "Un mensaje y lo que recibiría cada persona.",
          state: pkgs.data.length && withRecipient === pkgs.data.length ? "hecho" : pkgs.data.length ? "en_curso" : "pendiente",
          detail: pkgs.data.length
            ? `${plural(pkgs.data.length, "paquete", "paquetes")}${withRecipient < pkgs.data.length ? `; ${pkgs.data.length - withRecipient} sin destinatario` : ""}`
            : receivers
              ? "Aún no hay paquetes"
              : "Primero marca a alguien con «Puede recibir paquetes»",
          facts: pkgs.data.length
            ? pkgs.data.slice(0, 4).map((p) => `${p.title}: ${p.recipient ? `para ${p.recipient.name}` : "sin destinatario"}.`)
            : ["Cada paquete lleva un mensaje y lo que eliges del inventario y de tus documentos."],
          target: "paquetes",
          icon: "paquete",
          button: "Preparar un paquete",
        },
        {
          title: "Confirma de vez en cuando que estás bien",
          why: "Si no respondes, hay avisos y una revisión.",
          state: cont.data.open_case ? "en_curso" : "hecho",
          detail: cont.data.open_case ? "Tienes un aviso pendiente: confirma en «Actividad»" : `Próxima comprobación: ${formatDate(cont.data.next_check_at)}`,
          facts: [
            cont.data.open_case
              ? "Hay un aviso abierto. Con pulsar «Estoy bien» en «Actividad» se cierra."
              : "Si un día no respondes, primero llegan avisos y después una persona revisa el caso. La falta de respuesta nunca entrega nada por sí sola.",
          ],
          target: "actividad",
          icon: "bien",
          button: "Confirmar que estoy bien",
        },
        {
          title: "Repasa la preparación",
          why: "Lo que conviene completar o revisar.",
          state: !inv.data.length ? "pendiente" : issues.length ? "en_curso" : "hecho",
          detail: !inv.data.length ? "Cuando tengas algo en el inventario" : issues.length ? plural(issues.length, "asunto pendiente", "asuntos pendientes") : "Nada pendiente",
          facts: issues.length ? issues.slice(0, 3).map((i) => `${i.target.name}: ${i.message}`) : ["Cuando haya algo que completar o revisar, aparecerá aquí."],
          target: "preparacion",
          icon: "preparacion",
          button: "Ver qué falta",
        },
      ];
      setSteps(list);
      const nextIndex = list.findIndex((s) => !s.optional && s.state !== "hecho");
      setOpen(nextIndex >= 0 ? nextIndex : null);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return null; // la guía es una ayuda: si no carga, no estorba (cada apartado muestra sus propios errores)
  if (!steps || !summary) {
    return (
      <section className="plan" aria-labelledby="titulo-plan" data-testid="guide">
        <div className="plan__hero card">
          <h2 id="titulo-plan">Tu plan</h2>
          <p className="muted" role="status">
            Cargando tu plan…
          </p>
        </div>
      </section>
    );
  }
  const done = steps.filter((s) => s.state === "hecho").length;
  const nextIndex = steps.findIndex((s) => !s.optional && s.state !== "hecho");
  const next = nextIndex >= 0 ? steps[nextIndex] : steps.find((s) => s.state !== "hecho");
  const first = (userName ?? "").trim().split(/\s+/)[0];
  const lead = fresh
    ? "Te damos la bienvenida. Vamos paso a paso: cada uno lleva unos minutos y puedes dejarlo a medias."
    : next
      ? "Tus cuentas, documentos e instrucciones, organizados a tu ritmo."
      : "Tu plan está completo. Repásalo de vez en cuando para que siga al día.";
  const pct = Math.round((done / steps.length) * 100);
  const empty = summary.items + summary.people + summary.documents + summary.packages === 0;

  return (
    <section className="plan" aria-labelledby="eyebrow-plan titulo-plan" data-testid="guide">
      <div className="plan__hero card">
        <div className="plan__hello">
          <p className="plan__eyebrow" id="eyebrow-plan">
            Tu plan
          </p>
          <h2 id="titulo-plan">{first ? `Hola, ${first}` : "Hola"}</h2>
          <p className="plan__lead" data-testid={fresh ? "welcome" : undefined}>
            {lead}
          </p>
        </div>
        <div className="plan__progress">
          <p className="plan__count" id="progreso-plan">
            {done} de {steps.length} pasos completados
          </p>
          <div
            className="progress"
            role="progressbar"
            aria-labelledby="progreso-plan"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={done}
            aria-valuetext={`${done} de ${steps.length} pasos`}
          >
            <span className="progress__bar" style={{ transform: `translateX(${pct - 100}%)` }} />
          </div>
        </div>
        <div className="plan__cta">
          {next ? (
            <>
              <button type="button" className="btn btn--big" onClick={() => onGo(fresh ? "empezar" : next.target)} data-testid="continue-plan">
                {fresh ? "Empezar mi plan" : "Continuar mi plan"}
                <Icon name="seguir" />
              </button>
              <p className="plan__next">
                Siguiente: <strong>{next.title}</strong>
              </p>
            </>
          ) : (
            <button type="button" className="btn btn--secondary" onClick={() => onGo("preparacion")}>
              <Icon name="preparacion" />
              Revisar mi plan
            </button>
          )}
        </div>
      </div>

      <div className="plan__body">
        <div className="plan__journey card">
          <h3 className="plan__subhead">Tu recorrido</h3>
          <ol className="journey">
            {steps.map((s, i) => {
              const isNext = i === nextIndex;
              const expanded = open === i;
              return (
                <li key={s.title} className={`journey__step guide__step guide__step--${s.state}${isNext ? " journey__step--next" : ""}`}>
                  <span className="journey__node guide__badge" aria-hidden="true">
                    <Icon name={s.icon} size={20} />
                    {s.state === "hecho" && (
                      <span className="guide__tick">
                        <Icon name="hecho" size={11} />
                      </span>
                    )}
                  </span>
                  <div className="journey__main">
                    <h4 id={`guia-paso-${i + 1}`}>
                      {s.title}
                      {s.optional && <span className="tag tag--opcional">Opcional</span>}
                      {isNext && <span className="tag tag--next">Siguiente paso</span>}
                    </h4>
                    <p className="guide__why">
                      <span className={`step-state step-state--${s.state}`}>{STATE_LABEL[s.state]}</span> · <span className="guide__detail">{s.detail}</span>
                    </p>
                  </div>
                  <div className="journey__actions">
                    <button
                      type="button"
                      className={s.state === "hecho" ? "btn btn--link" : "btn btn--secondary btn--compact"}
                      onClick={() => onGo(s.target)}
                      aria-describedby={`guia-paso-${i + 1}`}
                    >
                      {s.state !== "hecho" && <Icon name={s.icon} size={18} />}
                      {s.button}
                    </button>
                    <button
                      type="button"
                      className="journey__toggle"
                      aria-expanded={expanded}
                      aria-controls={`paso-detalle-${i + 1}`}
                      aria-label={`${expanded ? "Ocultar" : "Ver"} el detalle del paso ${i + 1}`}
                      aria-describedby={`guia-paso-${i + 1}`}
                      onClick={() => setOpen(expanded ? null : i)}
                    >
                      <Icon name="abajo" size={18} />
                    </button>
                  </div>
                  <div className="journey__more" id={`paso-detalle-${i + 1}`} hidden={!expanded}>
                      <p>{s.why}</p>
                      <ul>
                        {s.facts.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                  </div>
                </li>
              );
            })}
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
        </div>

        <aside className="plan__summary card" aria-labelledby="resumen-titulo">
          <h3 className="plan__subhead" id="resumen-titulo">
            Resumen
          </h3>
          {empty ? (
            <div className="summary-empty">
              <Journal className="summary-empty__art" />
              <p>Aquí verás de un vistazo lo que vas guardando. Empieza por una cuenta importante, como tu correo.</p>
              <button type="button" className="btn btn--secondary btn--compact" onClick={() => onGo("empezar")}>
                <Icon name="mas" size={18} />
                Anotar mi primera cuenta
              </button>
            </div>
          ) : (
            <ul className="summary">
              <SummaryRow icon="inventario" label="Cuentas y servicios" value={String(summary.items)} onClick={() => onGo("inventario")} />
              <SummaryRow
                icon="personas"
                label="Personas de confianza"
                value={summary.people ? `${summary.people} · ${summary.accepted} ${summary.accepted === 1 ? "aceptada" : "aceptadas"}` : "0"}
                onClick={() => onGo("personas")}
              />
              <SummaryRow icon="documentos" label="Documentos" value={String(summary.documents)} onClick={() => onGo("documentos")} />
              <SummaryRow icon="paquete" label="Paquetes" value={String(summary.packages)} onClick={() => onGo("paquetes")} />
              <SummaryRow
                icon="calendario"
                label={summary.openCase ? "Aviso pendiente" : "Próxima comprobación"}
                value={summary.openCase ? "Confirma en Actividad" : formatDate(summary.nextCheck)}
                onClick={() => onGo("actividad")}
              />
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}

function SummaryRow({ icon, label, value, onClick }: { icon: IconName; label: string; value: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="summary__row" onClick={onClick}>
        <span className="summary__icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <span className="summary__label">
          <span className="sr-only">Ir a </span>
          {label}
          <span className="sr-only">: </span>
        </span>
        <span className="summary__value">{value}</span>
      </button>
    </li>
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
