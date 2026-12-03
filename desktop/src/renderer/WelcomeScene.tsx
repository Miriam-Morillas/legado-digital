import { useState } from "react";

import brand from "../../../config/brand.json";

/**
 * Zona visual de la bienvenida: titular de la marca, texto de apoyo y una explicación de tres temas que se elige con
 * clic o teclado (sin avance automático). Cada tema cambia la descripción y un detalle de la ilustración.
 * Las afirmaciones están comprobadas con el funcionamiento real (ver SPEC: revisión humana antes de cualquier entrega).
 */
const TOPICS = [
  {
    id: "organiza",
    label: "Organiza lo importante",
    text: "Anota tus cuentas, documentos e instrucciones en un solo lugar, a tu ritmo y sin prisas.",
  },
  {
    id: "personas",
    label: "Elige a tus personas",
    text: "Decide quién podría recibir cada cosa. Aceptar tu invitación no les da acceso a nada por sí solo.",
  },
  {
    id: "instrucciones",
    label: "Deja tus instrucciones",
    text: "Prepara un paquete con un mensaje para cada persona. Nada se entrega sin que una persona revisora lo apruebe.",
  },
] as const;
type TopicId = (typeof TOPICS)[number]["id"];

export function WelcomeScene() {
  const [topic, setTopic] = useState<TopicId>("organiza");
  const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];
  return (
    <section className="scene" aria-labelledby="scene-titular">
      <HandsArt topic={topic} />
      <h2 className="scene__headline" id="scene-titular">
        {brand.slogan}
      </h2>
      <p className="scene__support">Organiza tus cuentas, documentos e instrucciones y prepara lo importante para tus personas de confianza.</p>
      <div className="scene__topics" role="group" aria-label="Qué puedes hacer">
        {TOPICS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            className="scene__topic"
            aria-pressed={topic === t.id}
            aria-controls="scene-detalle"
            onClick={() => setTopic(t.id)}
          >
            <span className="scene__num" aria-hidden="true">
              {i + 1}
            </span>
            {t.label}
          </button>
        ))}
      </div>
      <p className="scene__detail" id="scene-detalle" aria-live="polite">
        {current.text}
      </p>
    </section>
  );
}

/** Manos que cuidan un sobre (el legado). El detalle de arriba cambia con el tema elegido. Decorativa. */
function HandsArt({ topic }: { topic: TopicId }) {
  const on = (id: TopicId) => `scene__extra${topic === id ? " scene__extra--on" : ""}`;
  return (
    <svg className="scene__art" viewBox="0 0 320 230" aria-hidden="true" focusable="false">
      <ellipse cx="160" cy="120" rx="140" ry="104" fill="var(--c-melocoton)" />
      <circle cx="262" cy="48" r="10" fill="var(--c-terracota-claro)" />
      <circle cx="58" cy="60" r="6" fill="var(--c-azul-claro)" />
      {/* detalles por tema */}
      <g className={on("organiza")}>
        <rect x="62" y="40" width="58" height="72" rx="6" fill="var(--c-superficie)" stroke="var(--c-borde)" strokeWidth="2" transform="rotate(-12 91 76)" />
        <path d="M74 62h30M74 74h26M74 86h30" stroke="var(--c-azul-claro)" strokeWidth="4" strokeLinecap="round" transform="rotate(-12 91 76)" />
      </g>
      <g className={on("personas")} fill="var(--c-superficie)" stroke="var(--c-azul-profundo)" strokeWidth="2.5">
        <circle cx="222" cy="52" r="10" />
        <path d="M204 86c2-12 9-18 18-18s16 6 18 18" />
        <circle cx="252" cy="62" r="8" />
        <path d="M238 92c1-9 7-14 14-14s13 5 14 14" />
      </g>
      <g className={on("instrucciones")}>
        <rect x="200" y="36" width="64" height="48" rx="5" fill="var(--c-superficie)" stroke="var(--c-borde)" strokeWidth="2" transform="rotate(10 232 60)" />
        <path d="M212 52h38M212 63h30" stroke="var(--c-azul-claro)" strokeWidth="4" strokeLinecap="round" transform="rotate(10 232 60)" />
        <path d="M250 96l26-30" stroke="var(--c-terracota)" strokeWidth="5" strokeLinecap="round" />
      </g>
      {/* sobre con sello de corazón */}
      <g transform="rotate(-4 160 112)">
        <rect x="112" y="78" width="96" height="66" rx="7" fill="var(--c-azul)" />
        <path d="M114 82l46 34 46-34" fill="none" stroke="var(--c-azul-claro)" strokeWidth="3" strokeLinejoin="round" />
        <path d="M160 126c-6.5-4.6-10-7.9-10-11.6 0-2.9 2.4-5 5-5 2.1 0 4 1.1 5 2.9 1-1.8 2.9-2.9 5-2.9 2.6 0 5 2.1 5 5 0 3.7-3.5 7-10 11.6Z" fill="var(--c-terracota-claro)" />
      </g>
      {/* manos que lo sostienen */}
      <g fill="var(--c-superficie)" stroke="var(--c-azul-profundo)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        <path d="M44 214c8-30 30-52 62-56l46-4c10-1 16 5 15 12-1 7-7 11-15 11l-30 2c8 2 13 8 12 14-1 8-9 12-18 11l-26-2c-14 4-25 10-34 18" />
        <path d="M276 214c-8-30-30-52-62-56l-46-4c-10-1-16 5-15 12 1 7 7 11 15 11l30 2c-8 2-13 8-12 14 1 8 9 12 18 11l26-2c14 4 25 10 34 18" />
      </g>
    </svg>
  );
}
