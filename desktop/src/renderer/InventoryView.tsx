import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import {
  ACTIONS,
  CATEGORIES,
  type ApiError,
  type Category,
  type InventoryInput,
  type InventoryItem,
  type PlannedAction,
} from "../shared/types";
import { ErrorBox, Field, formatDate, getBridge, todayIso } from "./ui";
import { Icon } from "./icons";

const EMPTY: InventoryInput = {
  name: "",
  category: "otros",
  service_url: "",
  instructions: "",
  action: "sin_decidir",
  responsible: "",
  access_hint: "",
  last_reviewed_on: null,
};

type Editing = { mode: "new" } | { mode: "edit"; item: InventoryItem } | null;

export function InventoryView() {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [action, setAction] = useState<PlannedAction | "">("");
  const [editing, setEditing] = useState<Editing>(null);
  const [confirming, setConfirming] = useState<InventoryItem | null>(null);
  const [status, setStatus] = useState("");
  const [hasAny, setHasAny] = useState<boolean | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const filtered = Boolean(q.trim() || category || action);

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await getBridge().listInventory({ q, category, action });
    if (r.ok) {
      setItems(r.data);
      if (!filtered) setHasAny(r.data.length > 0);
      else if (r.data.length > 0) setHasAny(true);
    } else setLoadError(r.error);
  }, [q, category, action, filtered]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), q ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, q]);

  const saved = (item: InventoryItem, wasNew: boolean) => {
    setEditing(null);
    setStatus(wasNew ? `«${item.name}» añadido.` : `Cambios guardados en «${item.name}».`);
    void load();
    window.setTimeout(() => addButton.current?.focus(), 0);
  };

  const remove = async (item: InventoryItem) => {
    const r = await getBridge().deleteInventory(item.id);
    setConfirming(null);
    if (r.ok || r.error.kind === "not_found") {
      setStatus(`«${item.name}» eliminado.`);
      void load();
    } else setStatus(`No se ha podido eliminar: ${r.error.message}`);
    window.setTimeout(() => addButton.current?.focus(), 0);
  };

  const clearFilters = () => {
    setQ("");
    setCategory("");
    setAction("");
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <div className="section-head">
        <h1 id="titulo-seccion" tabIndex={-1}>
          <span className="title-icon">
            <Icon name="legado" size={24} />
          </span>
          Mi legado
        </h1>
        <button
          ref={addButton}
          type="button"
          className="btn"
          onClick={() => setEditing({ mode: "new" })}
          disabled={editing !== null}
        >
          <Icon name="mas" />
          Añadir elemento
        </button>
      </div>
      <p className="intro">
        Anota tus cuentas, servicios y otros elementos digitales, y qué quieres que se haga con cada uno. Son instrucciones
        para tus personas de confianza: no cambian nada en esos servicios ni sustituyen un testamento.
      </p>

      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      {editing && (
        <ItemForm
          key={editing.mode === "edit" ? editing.item.id : "nuevo"}
          item={editing.mode === "edit" ? editing.item : null}
          onCancel={() => {
            setEditing(null);
            window.setTimeout(() => addButton.current?.focus(), 0);
          }}
          onSaved={saved}
        />
      )}

      <div className="toolbar" role="search" aria-label="Buscar y filtrar el inventario">
        <Field label="Buscar">
          {(a) => (
            <input
              {...a}
              type="search"
              placeholder="Nombre, dirección, instrucciones…"
              value={q}
              maxLength={100}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
        </Field>
        <Field label="Categoría">
          {(a) => (
            <select {...a} value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
              <option value="">Todas</option>
              {Object.entries(CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Acción prevista">
          {(a) => (
            <select {...a} value={action} onChange={(e) => setAction(e.target.value as PlannedAction | "")}>
              <option value="">Todas</option>
              {Object.entries(ACTIONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <ErrorBox error={loadError} onRetry={() => void load()} />

      {items === null && !loadError && (
        <p className="muted" role="status">
          Cargando tu inventario…
        </p>
      )}

      {items && items.length === 0 && !filtered && hasAny === false && (
        <div className="empty">
          <p>
            <strong>Todavía no has añadido nada.</strong>
          </p>
          <p>
            Empieza por lo que más te preocupa: tu correo, tus fotos o una suscripción. Puedes dejar la acción «Sin
            decidir» y completarla más adelante.
          </p>
        </div>
      )}

      {items && items.length === 0 && filtered && (
        <div className="empty">
          <p>Ningún elemento coincide con la búsqueda o los filtros.</p>
          <button type="button" className="btn btn--secondary" onClick={clearFilters}>
            Quitar filtros
          </button>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <p className="muted">
            {items.length === 1 ? "1 elemento" : `${items.length} elementos`}
            {filtered ? " con estos filtros" : ""}
          </p>
          <ul className="items" aria-label="Elementos del inventario">
            {items.map((item) => (
              <li key={item.id} className="item" data-testid="inventory-item">
                <div className="item__main">
                  <h2 className="item__name">{item.name}</h2>
                  <p className="item__meta">
                    <span>{item.category_label}</span>
                    <span className={`tag tag--${item.action}`}>{item.action_label}</span>
                    {item.responsible && <span>Responsable: {item.responsible}</span>}
                  </p>
                  {item.instructions && <p className="item__text">{item.instructions}</p>}
                  {item.service_url && <p className="item__url">{item.service_url}</p>}
                  {item.access_hint && <p className="item__hint">Acceso: {item.access_hint}</p>}
                  <p className="item__date">
                    {item.last_reviewed_on ? `Revisado el ${formatDate(item.last_reviewed_on)}` : "Sin fecha de revisión"}
                  </p>
                </div>
                {confirming?.id === item.id ? (
                  <div className="confirm" role="group" aria-label={`Confirmar eliminación de ${item.name}`}>
                    <p>¿Eliminar «{item.name}»? No se puede deshacer.</p>
                    <button type="button" className="btn btn--danger" onClick={() => void remove(item)} autoFocus>
                      Sí, eliminar
                    </button>
                    <button type="button" className="btn btn--secondary" onClick={() => setConfirming(null)}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="item__actions">
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => setEditing({ mode: "edit", item })}
                      disabled={editing !== null}
                      aria-label={`Editar ${item.name}`}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn--danger-quiet"
                      onClick={() => setConfirming(item)}
                      aria-label={`Eliminar ${item.name}`}
                    >
                      Eliminar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ItemForm(props: { item: InventoryItem | null; onCancel: () => void; onSaved: (item: InventoryItem, wasNew: boolean) => void }) {
  const initial: InventoryInput = props.item
    ? {
        name: props.item.name,
        category: props.item.category,
        service_url: props.item.service_url,
        instructions: props.item.instructions,
        action: props.item.action,
        responsible: props.item.responsible,
        access_hint: props.item.access_hint,
        last_reviewed_on: props.item.last_reviewed_on,
      }
    : EMPTY;
  const [data, setData] = useState<InventoryInput>(initial);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => first.current?.focus(), []);

  const set = <K extends keyof InventoryInput>(key: K, value: InventoryInput[K]) => setData((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data.name.trim()) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { name: ["Escribe un nombre."] } });
      first.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const bridge = getBridge();
    const payload = { ...data, last_reviewed_on: data.last_reviewed_on || null };
    const r = props.item ? await bridge.updateInventory(props.item.id, payload) : await bridge.createInventory(payload);
    setBusy(false);
    if (r.ok) props.onSaved(r.data, !props.item);
    else setError(r.error);
  };

  const f = error?.fields ?? {};
  const title = props.item ? `Editar «${props.item.name}»` : "Añadir un elemento";

  return (
    <form
      className="form card form--panel"
      onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => e.key === "Escape" && props.onCancel()}
      noValidate
      aria-labelledby="titulo-formulario"
      aria-busy={busy}
    >
      <h2 id="titulo-formulario">{title}</h2>
      <ErrorBox error={error && !error.fields ? error : null} />
      {error?.fields && (
        <p className="notice notice--error" role="alert">
          Revisa los campos marcados.
        </p>
      )}
      <div className="grid-2">
        <Field label="Nombre" required errors={f.name}>
          {(a) => <input {...a} ref={first} maxLength={120} value={data.name} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Categoría" required errors={f.category}>
          {(a) => (
            <select {...a} value={data.category} onChange={(e) => set("category", e.target.value as Category)}>
              {Object.entries(CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <fieldset className="choices">
        <legend>¿Qué quieres que se haga?</legend>
        {Object.entries(ACTIONS).map(([value, label]) => (
          <label key={value} className="choice">
            <input
              type="radio"
              name="accion"
              value={value}
              checked={data.action === value}
              onChange={() => set("action", value as PlannedAction)}
            />
            {label}
          </label>
        ))}
        {f.action && <p className="field__errors">⚠ {f.action.join(" ")}</p>}
      </fieldset>

      <div className="grid-2">
        <Field label="Responsable previsto" help="Quién se encargará. Por ahora es un nombre de texto." errors={f.responsible}>
          {(a) => <input {...a} maxLength={120} value={data.responsible} onChange={(e) => set("responsible", e.target.value)} />}
        </Field>
        <Field label="Dirección del servicio" help="Opcional. Empieza por https://" errors={f.service_url}>
          {(a) => (
            <input
              {...a}
              type="url"
              inputMode="url"
              maxLength={500}
              placeholder="https://"
              value={data.service_url}
              onChange={(e) => set("service_url", e.target.value)}
            />
          )}
        </Field>
      </div>

      <Field label="Instrucciones" help="Qué hay que hacer, paso a paso, y a quién avisar." errors={f.instructions}>
        {(a) => <textarea {...a} rows={4} maxLength={5000} value={data.instructions} onChange={(e) => set("instructions", e.target.value)} />}
      </Field>

      <Field
        label="Dónde está el acceso"
        help="Indica dónde está, no la contraseña. Por ejemplo: «En Bitwarden, carpeta Familia» o «En KeePassXC, grupo Familia». Un gestor de contraseñas como Bitwarden o KeePassXC es un buen complemento; Legado Digital no pide ni guarda contraseñas de otros servicios."
        errors={f.access_hint}
      >
        {(a) => <input {...a} maxLength={300} value={data.access_hint} onChange={(e) => set("access_hint", e.target.value)} />}
      </Field>

      <Field label="Última revisión" help="Cuándo comprobaste por última vez que estas instrucciones siguen bien." errors={f.last_reviewed_on}>
        {(a) => (
          <input
            {...a}
            type="date"
            max={todayIso()}
            value={data.last_reviewed_on ?? ""}
            onChange={(e) => set("last_reviewed_on", e.target.value || null)}
          />
        )}
      </Field>

      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Guardando…" : props.item ? "Guardar cambios" : "Añadir"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={props.onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
