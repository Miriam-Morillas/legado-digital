import { useCallback, useEffect, useRef, useState } from "react";

import type { ApiError, GuidanceContent, GuidanceStatus, GuidanceTask, GuidanceTopic } from "../shared/types";
import { ErrorBox, formatDate, getBridge } from "./ui";

/** Lo que se ve en cada momento de la conversación. */
type Step = { kind: "node"; id: string } | { kind: "plan"; id: string } | { kind: "topic"; id: string };

const STATUS: { value: GuidanceStatus; label: string }[] = [
  { value: "pendiente", label: "Pendiente" },
  { value: "en_curso", label: "En curso" },
  { value: "hecho", label: "Hecho" },
];

function toStep(next: string): Step {
  const [kind, ref] = next.split(":");
  if (ref && (kind === "topic" || kind === "plan")) return { kind, id: ref };
  return { kind: "node", id: next };
}

/**
 * «Necesito orientación» (SPEC §11 quater, E01): una conversación guiada que pregunta una cosa cada vez y responde con
 * contenido oficial preparado y revisado, sin IA. Útil aunque la persona fallecida no usara Legado Digital. Orientar no
 * da acceso a ningún legado. La lista de trámites es una anotación propia.
 */
export function GuidanceView() {
  const [data, setData] = useState<GuidanceContent | null>(null);
  const [tasks, setTasks] = useState<GuidanceTask[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [path, setPath] = useState<{ step: Step; answer?: string }[]>([]);
  const [status, setStatus] = useState("");
  const current = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const [c, t] = await Promise.all([getBridge().getGuidance(), getBridge().listGuidanceTasks()]);
    if (!c.ok) return setError(c.error);
    if (!t.ok) return setError(t.error);
    setError(null);
    setData(c.data);
    setTasks(t.data);
    setPath((p) => (p.length ? p : [{ step: { kind: "node", id: c.data.start } }]));
  }, []);
  useEffect(() => void load(), [load]);
  useEffect(() => current.current?.focus(), [path.length]);

  const choose = (label: string, next: string) => setPath((p) => [...p.slice(0, -1), { ...p[p.length - 1], answer: label }, { step: toStep(next) }]);
  const back = () => setPath((p) => (p.length > 1 ? [...p.slice(0, -2), { step: p[p.length - 2].step }] : p));
  const restart = () => data && setPath([{ step: { kind: "node", id: data.start } }]);
  /** Abre «Por dónde empezar» como si se hubiera elegido en la primera pregunta (conserva el camino para volver). */
  const startPlan = () => {
    if (!data) return;
    const opt = data.nodes[data.start].options.find((o) => o.next.startsWith("plan:"));
    if (opt) setPath([{ step: { kind: "node", id: data.start }, answer: opt.label }, { step: toStep(opt.next) }]);
  };

  const addTask = async (topic: string) => {
    const r = await getBridge().addGuidanceTask(topic);
    if (!r.ok) return setStatus(`No se ha podido añadir: ${r.error.message}`);
    setTasks((ts) => (ts.some((t) => t.id === r.data.id) ? ts : [...ts, r.data]));
    setStatus(`«${r.data.title}» está en tu lista.`);
  };
  const setTaskStatus = async (task: GuidanceTask, value: GuidanceStatus) => {
    const r = await getBridge().setGuidanceTaskStatus(task.id, value);
    if (!r.ok) return setStatus(`No se ha podido guardar: ${r.error.message}`);
    setTasks((ts) => ts.map((t) => (t.id === task.id ? r.data : t)));
    setStatus(`«${task.title}»: ${r.data.status_label}.`);
  };
  const removeTask = async (task: GuidanceTask) => {
    const r = await getBridge().deleteGuidanceTask(task.id);
    if (!r.ok && r.error.kind !== "not_found") return setStatus(`No se ha podido quitar: ${r.error.message}`);
    setTasks((ts) => ts.filter((t) => t.id !== task.id));
    setStatus(`«${task.title}» quitado de tu lista.`);
  };

  const last = path[path.length - 1];
  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Necesito orientación
      </h1>
      <p className="intro">Qué hacer cuando fallece alguien, paso a paso y con el enlace oficial de cada trámite.</p>
      {data && (
        <div className="notice guidance__scope" role="note">
          <p>
            <strong>Información general, no asesoramiento jurídico.</strong> Comprueba siempre la página oficial enlazada.
          </p>
          <p className="guidance__sources">
            <span>Fuentes oficiales: {sourcesOf(data)}.</span>
            <span>Ámbito: España.</span>
            <span>Revisado el {formatDate(data.checked_at)}.</span>
          </p>
          <details>
            <summary>Leer el aviso completo</summary>
            <p>{data.disclaimer}</p>
          </details>
        </div>
      )}
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <ErrorBox error={error} onRetry={() => void load()} />
      {!data && !error && (
        <p className="muted" role="status">
          Cargando…
        </p>
      )}

      {data && last && (
        <div className="guidance">
          <ol className="guidance__trail" aria-label="Lo que has respondido">
            {path.slice(0, -1).map((p, i) => (
              <li key={i}>
                <span className="muted">{p.step.kind === "node" ? data.nodes[p.step.id].question : ""}</span> <strong>{p.answer}</strong>
              </li>
            ))}
          </ol>

          <div className="card guidance__current" data-testid="guidance-step">
            {last.step.kind === "node" && (
              <>
                <h2 ref={current} tabIndex={-1}>
                  {data.nodes[last.step.id].question}
                </h2>
                {data.nodes[last.step.id].options
                  .filter((o) => o.next.startsWith("plan:"))
                  .map((o) => (
                    <button key={o.next} type="button" className="btn guidance__featured" onClick={() => choose(o.label, o.next)}>
                      {o.label}
                    </button>
                  ))}
                <div className="guidance__options">
                  {data.nodes[last.step.id].options
                    .filter((o) => !o.next.startsWith("plan:"))
                    .map((o) => (
                      <button key={o.next} type="button" className="btn btn--secondary guidance__option" onClick={() => choose(o.label, o.next)}>
                        {o.label}
                      </button>
                    ))}
                </div>
              </>
            )}
            {last.step.kind === "plan" && (
              <>
                <h2 ref={current} tabIndex={-1}>
                  {data.plans[last.step.id].title}
                </h2>
                <p>{data.plans[last.step.id].intro}</p>
                <ol className="guidance__plan">
                  {data.plans[last.step.id].topics.map((id) => (
                    <li key={id}>
                      <TopicCard id={id} topic={data.topics[id]} inList={tasks.some((t) => t.topic === id)} onAdd={() => void addTask(id)} level={3} />
                    </li>
                  ))}
                </ol>
              </>
            )}
            {last.step.kind === "topic" && (
              <TopicCard
                id={last.step.id}
                topic={data.topics[last.step.id]}
                inList={tasks.some((t) => t.topic === last.step.id)}
                onAdd={() => void addTask(last.step.id)}
                headingRef={current}
                level={2}
              />
            )}
            {path.length > 1 && (
              <div className="actions">
                <button type="button" className="btn btn--secondary" onClick={back}>
                  Volver a la pregunta anterior
                </button>
                <button type="button" className="btn btn--secondary" onClick={restart}>
                  Empezar de nuevo
                </button>
              </div>
            )}
          </div>

          <div className="card" role="region" aria-labelledby="titulo-lista">
            <h2 id="titulo-lista">Mi lista de trámites</h2>
            <p className="hint">Es solo una anotación tuya para no perder el hilo: marcar «Hecho» no comunica nada a ninguna administración.</p>
            {tasks.length === 0 ? (
              <div className="empty">
                <p>Todavía no has guardado ningún trámite.</p>
                <button type="button" className="btn btn--secondary" onClick={startPlan}>
                  Ver por dónde empezar
                </button>
              </div>
            ) : (
              <ul className="items" aria-label="Trámites de mi lista">
                {tasks.map((t) => (
                  <li key={t.id} className="item" data-testid="guidance-task">
                    <div className="item__main">
                      <h3 className="item__name">{t.title}</h3>
                    </div>
                    <div className="item__actions">
                      <label>
                        <span className="sr-only">Estado de «{t.title}»</span>
                        <select value={t.status} onChange={(e) => void setTaskStatus(t, e.target.value as GuidanceStatus)}>
                          {STATUS.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="button" className="btn btn--secondary" onClick={() => void removeTask(t)} aria-label={`Quitar «${t.title}» de mi lista`}>
                        Quitar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function TopicCard(props: {
  id: string;
  topic: GuidanceTopic;
  inList: boolean;
  onAdd: () => void;
  level: 2 | 3;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
}) {
  const { topic } = props;
  const Heading = props.level === 2 ? "h2" : "h3";
  return (
    <div className="guidance__topic" data-testid="guidance-topic">
      <Heading ref={props.headingRef} tabIndex={-1}>
        {topic.title}
      </Heading>
      <p>
        <strong>Siguiente paso:</strong> {topic.next_step}
      </p>
      <p>
        <strong>Para qué sirve:</strong> {topic.purpose}
      </p>
      {topic.needs.length > 0 && (
        <>
          <p>
            <strong>Qué necesitas:</strong>
          </p>
          <ul>
            {topic.needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      )}
      {topic.deadline && (
        <p>
          <strong>Plazo:</strong> {topic.deadline}
        </p>
      )}
      {topic.where.length > 0 && (
        <p>
          <strong>Dónde se hace:</strong>{" "}
          {topic.where.map((w, i) => (
            <span key={w.url}>
              {i > 0 && " · "}
              <a href={w.url} target="_blank" rel="noopener noreferrer">
                {w.label}
                <span className="sr-only"> (se abre en tu navegador)</span>
              </a>
            </span>
          ))}
        </p>
      )}
      <p className="hint">{topic.source ? `Fuente: ${topic.source.name}.` : "Sin fuente oficial única: orientación general."}</p>
      <button type="button" className="btn" onClick={props.onAdd} disabled={props.inList} aria-label={props.inList ? `Ya está en tu lista: ${topic.title}` : `Añadir a mi lista: ${topic.title}`}>
        {props.inList ? "Ya está en tu lista" : "Añadir a mi lista"}
      </button>
    </div>
  );
}

/** Nombres de las fuentes oficiales del contenido, sin repetir. */
function sourcesOf(data: GuidanceContent): string {
  const names = Object.values(data.topics)
    .map((t) => t.source?.name)
    .filter((n): n is string => Boolean(n));
  return [...new Set(names)].join(", ");
}
