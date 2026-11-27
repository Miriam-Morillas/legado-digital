import { useState } from "react";

import { GuideCard, type GuideTarget } from "./GuideCard";

import { InventoryView } from "./InventoryView";
import { PackagesView } from "./PackagesView";
import { ReadinessView } from "./ReadinessView";

/** «Mi legado»: guía de inicio y, en pestañas, el inventario, los paquetes por destinatario y la preparación. */
export function LegacyView({ onGo, userName }: { onGo: (section: "personas" | "documentos" | "actividad") => void; userName?: string }) {
  const [tab, setTab] = useState<"inventario" | "paquetes" | "preparacion">("inventario");
  const go = (target: GuideTarget) => {
    if (target === "empezar") {
      setTab("inventario");
      setTimeout(() => document.querySelector<HTMLButtonElement>("main .section-head button.btn")?.click(), 0);
    } else if (target === "inventario" || target === "paquetes" || target === "preparacion") {
      setTab(target);
      // El foco va al título de la pestaña elegida (como al cambiar de apartado).
      setTimeout(() => document.querySelector<HTMLElement>("main h1")?.focus(), 0);
    } else onGo(target);
  };
  return (
    <>
      {tab === "inventario" && <GuideCard onGo={go} userName={userName} />}
      <nav className="tabs tabs--section" aria-label="Partes de Mi legado">
        <button type="button" className="tab" aria-current={tab === "inventario" ? "page" : undefined} onClick={() => setTab("inventario")}>
          Inventario
        </button>
        <button type="button" className="tab" aria-current={tab === "paquetes" ? "page" : undefined} onClick={() => setTab("paquetes")}>
          Paquetes
        </button>
        <button type="button" className="tab" aria-current={tab === "preparacion" ? "page" : undefined} onClick={() => setTab("preparacion")}>
          Preparación
        </button>
      </nav>
      {tab === "inventario" ? <InventoryView /> : tab === "paquetes" ? <PackagesView /> : <ReadinessView />}
    </>
  );
}
