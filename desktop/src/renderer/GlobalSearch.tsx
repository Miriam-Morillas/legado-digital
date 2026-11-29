import { useEffect, useId, useRef, useState } from "react";

import type { DocumentItem, InventoryItem, TrustedPerson } from "../shared/types";
import { Icon, type IconName } from "./icons";
import { getBridge } from "./ui";

/**
 * Búsqueda general de la barra superior (estilo de las capturas de clase: «buscar primero»).
 *
 * Busca en el inventario, las personas de confianza y los documentos del titular con las mismas llamadas que usan
 * sus apartados (el servidor ya filtra por propietario). No guarda nada: los datos se piden al escribir y se olvidan
 * al cerrar. Elegir un resultado lleva a su apartado.
 */
type Hit = { key: string; label: string; detail: string; section: string };
type Group = { title: string; icon: IconName; hits: Hit[] };

const MIN_CHARS = 2;
const PER_GROUP = 5;

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function matches(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = normalize(query.trim());
  return fields.some((f) => f && normalize(f).includes(q));
}

export function GlobalSearch(props: { onGo: (section: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panelId = useId();

  useEffect(() => {
    const q = query.trim();
    if (q.length < MIN_CHARS) {
      setGroups(null);
      setFailed(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const bridge = getBridge();
      const [inventory, people, documents] = await Promise.all([
        bridge.listInventory({ q }),
        bridge.listPeople(),
        bridge.listDocuments(),
      ]);
      if (cancelled) return;
      if (!inventory.ok && !people.ok && !documents.ok) {
        setFailed(true);
        setGroups([]);
        return;
      }
      setFailed(false);
      const items: InventoryItem[] = inventory.ok ? inventory.data : [];
      const persons: TrustedPerson[] = people.ok ? people.data : [];
      const docs: DocumentItem[] = documents.ok ? documents.data : [];
      setGroups([
        {
          title: "Mi legado",
          icon: "inventario",
          hits: items.map((i) => ({ key: `i${i.id}`, label: i.name, detail: i.category_label, section: "legado" })),
        },
        {
          title: "Personas de confianza",
          icon: "personas",
          hits: persons
            .filter((p) => matches(q, p.name, p.email, p.relationship))
            .map((p) => ({ key: `p${p.id}`, label: p.name, detail: p.relationship || p.status_label, section: "personas" })),
        },
        {
          title: "Documentos",
          icon: "documentos",
          hits: docs
            .filter((d) => matches(q, d.title, d.description, d.original_name))
            .map((d) => ({ key: `d${d.id}`, label: d.title, detail: d.kind_label, section: "documentos" })),
        },
      ]);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const total = groups?.reduce((n, g) => n + g.hits.length, 0) ?? 0;
  const showPanel = open && query.trim().length >= MIN_CHARS && groups !== null;

  const choose = (section: string) => {
    setOpen(false);
    setQuery("");
    props.onGo(section);
  };

  return (
    <div
      className="search"
      ref={box}
      role="search"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          input.current?.focus();
        }
      }}
    >
      <label htmlFor="busqueda-general" className="sr-only">
        Buscar en tu legado
      </label>
      <span className="search__icon" aria-hidden="true">
        <Icon name="buscar" size={18} />
      </span>
      <input
        ref={input}
        id="busqueda-general"
        className="search__input"
        type="search"
        placeholder="Buscar en tu legado"
        autoComplete="off"
        value={query}
        aria-controls={panelId}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      <p className="sr-only" aria-live="polite">
        {showPanel ? (total === 0 ? "Sin resultados." : `${total} resultados.`) : ""}
      </p>
      <div id={panelId} className="search__panel" hidden={!showPanel}>
        {failed ? (
          <p className="search__empty">No se ha podido buscar ahora. Comprueba la conexión y vuelve a probar.</p>
        ) : total === 0 ? (
          <p className="search__empty">Sin resultados para «{query.trim()}».</p>
        ) : (
          groups
            ?.filter((g) => g.hits.length > 0)
            .map((g) => (
              <section key={g.title} className="search__group" aria-label={g.title}>
                <p className="search__group-title">
                  <Icon name={g.icon} size={16} />
                  {g.title}
                  <span className="search__count">{g.hits.length}</span>
                </p>
                <ul>
                  {g.hits.slice(0, PER_GROUP).map((h) => (
                    <li key={h.key}>
                      <button type="button" className="search__hit" onClick={() => choose(h.section)}>
                        <span className="search__label">{h.label}</span>
                        {h.detail && <span className="search__detail">{h.detail}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                {g.hits.length > PER_GROUP && (
                  <button type="button" className="btn btn--link search__more" onClick={() => choose(g.hits[0].section)}>
                    <span className="sr-only">{g.title}: </span>ver los {g.hits.length}
                  </button>
                )}
              </section>
            ))
        )}
      </div>
    </div>
  );
}
