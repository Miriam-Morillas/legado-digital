import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { ApiError, DocumentItem, InventoryItem, Package, PackageInput, TrustedPerson } from "../shared/types";
import { ErrorBox, Field, focusWhenReady, getBridge } from "./ui";
import { Icon } from "./icons";

type Mode = { kind: "list" } | { kind: "new" } | { kind: "edit"; pkg: Package } | { kind: "view"; pkg: Package };

/** Paquetes por destinatario (M11): qué recibiría cada persona. Prepararlos no da acceso a nadie. */
export function PackagesView() {
  const [packages, setPackages] = useState<Package[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [confirm, setConfirm] = useState<Package | null>(null);
  const [status, setStatus] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await getBridge().listPackages();
    if (r.ok) setPackages(r.data);
    else setLoadError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const back = (message = "") => {
    setMode({ kind: "list" });
    if (message) setStatus(message);
    void load();
    focusWhenReady(addButton);
  };

  const open = async (p: Package, kind: "view" | "edit") => {
    setStatus("");
    const r = await getBridge().getPackage(p.id);
    if (r.ok) setMode({ kind, pkg: r.data });
    else setStatus(`No se ha podido abrir: ${r.error.message}`);
  };

  const remove = async (p: Package) => {
    setConfirm(null);
    const r = await getBridge().deletePackage(p.id);
    back(r.ok || r.error.kind === "not_found" ? `Paquete «${p.title}» eliminado.` : `No se ha podido eliminar: ${r.error.message}`);
  };

  if (mode.kind === "new" || mode.kind === "edit") {
    return <PackageForm pkg={mode.kind === "edit" ? mode.pkg : null} onCancel={() => back()} onSaved={(p, isNew) => back(isNew ? `Paquete «${p.title}» preparado.` : `Cambios guardados en «${p.title}».`)} />;
  }

  return (
    <section aria-labelledby="titulo-paquetes">
      <div className="section-head">
        <h1 id="titulo-paquetes" tabIndex={-1}>
          Paquetes
        </h1>
        <button ref={addButton} type="button" className="btn" onClick={() => setMode({ kind: "new" })}>
          <Icon name="paquete" />
          Preparar paquete
        </button>
      </div>
      <p className="intro">
        Un paquete es lo que preparas para una persona: un mensaje y una selección de documentos e instrucciones de tu
        legado.
      </p>
      <div className="notice notice--ok" role="note">
        <p>
          <strong>Nadie lo recibe todavía.</strong> Preparar un paquete no da acceso a su destinatario. Solo podría
          recibirlo tras una revisión aprobada, nunca por inactividad. Los mensajes se guardan cifrados en el servidor.
        </p>
      </div>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      {mode.kind === "view" && <PackagePreview pkg={mode.pkg} onClose={() => back()} />}

      <ErrorBox error={loadError} onRetry={() => void load()} />
      {packages === null && !loadError && (
        <p className="muted" role="status">
          Cargando tus paquetes…
        </p>
      )}
      {packages && packages.length === 0 && (
        <div className="empty">
          <p>
            <strong>Todavía no has preparado ningún paquete.</strong>
          </p>
          <p>Primero añade a alguien en «Personas de confianza» y marca «Puede recibir paquetes».</p>
        </div>
      )}
      {packages && packages.length > 0 && (
        <ul className="items" aria-label="Paquetes">
          {packages.map((p) => (
            <li key={p.id} className="item" data-testid="package">
              <div className="item__main">
                <h2 className="item__name">{p.title}</h2>
                <p className="item__meta">
                  <span>{p.recipient ? `Para ${p.recipient.name}` : "Sin destinatario"}</span>
                  {p.recipient && <span className={`tag tag--persona-${p.recipient.status}`}>{p.recipient.status_label}</span>}
                  <span>{count(p.documents.length, "documento", "documentos")}</span>
                  <span>{count(p.inventory_items.length, "instrucción", "instrucciones")}</span>
                  {p.has_message && <span>Con mensaje</span>}
                  {p.secret && <span>Con nota de un solo uso</span>}
                </p>
                {warning(p) && <p className="item__hint"><Icon name="aviso" size={16} className="icon--linea" />{warning(p)}</p>}
              </div>
              {confirm?.id === p.id ? (
                <div className="confirm" role="group" aria-label={`Confirmar eliminación de ${p.title}`}>
                  <p>¿Eliminar el paquete «{p.title}»? Los documentos y las instrucciones no se borran.</p>
                  <button type="button" className="btn btn--danger" onClick={() => void remove(p)} autoFocus>
                    Sí, eliminar
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setConfirm(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <div className="item__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => void open(p, "view")} aria-label={`Ver lo que recibiría: ${p.title}`}>
                    Lo que recibiría
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => void open(p, "edit")} aria-label={`Editar ${p.title}`}>
                    Editar
                  </button>
                  <button type="button" className="btn btn--danger-quiet" onClick={() => setConfirm(p)} aria-label={`Eliminar ${p.title}`}>
                    Eliminar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function warning(p: Package): string {
  if (!p.recipient) return "Falta elegir a quién va dirigido.";
  if (p.recipient.status !== "aceptada") return `${p.recipient.name} aún no ha aceptado tu invitación.`;
  if (p.documents.length + p.inventory_items.length === 0 && !p.has_message) return "Está vacío.";
  return "";
}

function PackagePreview({ pkg, onClose }: { pkg: Package; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="card preview" role="region" aria-labelledby="titulo-vista" data-testid="package-preview">
      <h2 id="titulo-vista" ref={heading} tabIndex={-1}>
        Lo que recibiría {pkg.recipient?.name ?? "su destinatario"}: «{pkg.title}»
      </h2>
      <p className="hint">Es una vista para ti. {pkg.recipient?.name ?? "Nadie"} no tiene acceso a nada de esto ahora.</p>
      <h3>Mensaje</h3>
      {pkg.message ? <blockquote className="message">{pkg.message}</blockquote> : <p className="muted">Sin mensaje.</p>}
      {pkg.secret && (
        <>
          <h3>Nota de un solo uso</h3>
          <p>
            «{pkg.secret.label}» <span className="muted">(contenido oculto: solo lo verá una vez su destinatario)</span>
          </p>
        </>
      )}
      <h3>Documentos</h3>
      {pkg.documents.length ? (
        <ul>
          {pkg.documents.map((d) => (
            <li key={d.id}>
              {d.title} <span className="muted">({d.kind_label})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Ninguno.</p>
      )}
      <h3>Instrucciones de tu legado</h3>
      {pkg.inventory_items.length ? (
        <ul>
          {pkg.inventory_items.map((i) => (
            <li key={i.id}>
              {i.name} <span className="muted">({i.category_label} · {i.action_label})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Ninguna.</p>
      )}
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}

function PackageForm(props: { pkg: Package | null; onCancel: () => void; onSaved: (p: Package, isNew: boolean) => void }) {
  const p = props.pkg;
  const [data, setData] = useState<PackageInput>({
    title: p?.title ?? "",
    recipient: p?.recipient?.id ?? null,
    message: p?.message ?? "",
    documents: p?.documents.map((d) => d.id) ?? [],
    inventory_items: p?.inventory_items.map((i) => i.id) ?? [],
    secret_label: p?.secret?.label ?? "",
    secret_note: "",
    remove_secret: false,
  });
  const [people, setPeople] = useState<TrustedPerson[] | null>(null);
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const b = getBridge();
    void b.listPeople().then((r) => setPeople(r.ok ? r.data : []));
    void b.listDocuments().then((r) => setDocs(r.ok ? r.data : []));
    void b.listInventory({}).then((r) => setItems(r.ok ? r.data : []));
  }, []);

  const toggle = (key: "documents" | "inventory_items", id: number) =>
    setData((d) => ({ ...d, [key]: d[key].includes(id) ? d[key].filter((x) => x !== id) : [...d[key], id] }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data.title.trim()) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { title: ["Escribe un título."] } });
      first.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const payload: Partial<PackageInput> = { ...data };
    if (!payload.remove_secret) delete payload.remove_secret;
    if (!payload.secret_note) delete payload.secret_note;
    if (!payload.secret_label && !payload.secret_note) delete payload.secret_label;
    const r = p ? await getBridge().updatePackage(p.id, payload) : await getBridge().createPackage(payload as PackageInput);
    setBusy(false);
    if (r.ok) props.onSaved(r.data, !p);
    else setError(r.error);
  };

  const receivers = (people ?? []).filter((x) => x.can_receive);
  const f = error?.fields ?? {};
  return (
    <form className="form card form--panel" onSubmit={(e) => void submit(e)} onKeyDown={(e) => e.key === "Escape" && props.onCancel()} noValidate aria-labelledby="titulo-paquete" aria-busy={busy}>
      <h1 id="titulo-paquete" tabIndex={-1}>
        {p ? `Editar «${p.title}»` : "Preparar un paquete"}
      </h1>
      <ErrorBox error={error && !error.fields ? error : null} />
      {error?.fields && (
        <p className="notice notice--error" role="alert">
          Revisa los campos marcados.
        </p>
      )}
      <div className="grid-2">
        <Field label="Título" required errors={f.title}>
          {(a) => <input {...a} ref={first} maxLength={120} value={data.title} onChange={(e) => setData({ ...data, title: e.target.value })} />}
        </Field>
        <Field label="Para" help="Solo aparecen personas con «Puede recibir paquetes»." errors={f.recipient}>
          {(a) => (
            <select {...a} value={data.recipient ?? ""} onChange={(e) => setData({ ...data, recipient: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Sin elegir todavía</option>
              {receivers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.status_label.toLowerCase()})
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Mensaje" help="Se guarda cifrado. Solo lo leería tras una entrega aprobada." errors={f.message}>
        {(a) => <textarea {...a} rows={5} maxLength={10000} value={data.message} onChange={(e) => setData({ ...data, message: e.target.value })} />}
      </Field>

      <fieldset className="pick">
        <legend>Documentos</legend>
        {docs === null ? (
          <p className="muted">Cargando…</p>
        ) : docs.length === 0 ? (
          <p className="muted">No has subido documentos.</p>
        ) : (
          docs.map((d) => (
            <label key={d.id} className="choice">
              <input type="checkbox" checked={data.documents.includes(d.id)} onChange={() => toggle("documents", d.id)} />
              {d.title} <span className="muted">({d.kind_label})</span>
            </label>
          ))
        )}
        {f.documents && <p className="field__errors"><Icon name="aviso" size={16} className="icon--linea" />{f.documents.join(" ")}</p>}
      </fieldset>

      <fieldset className="pick">
        <legend>Instrucciones de tu legado</legend>
        {items === null ? (
          <p className="muted">Cargando…</p>
        ) : items.length === 0 ? (
          <p className="muted">Tu inventario está vacío.</p>
        ) : (
          items.map((i) => (
            <label key={i.id} className="choice">
              <input type="checkbox" checked={data.inventory_items.includes(i.id)} onChange={() => toggle("inventory_items", i.id)} />
              {i.name} <span className="muted">({i.action_label})</span>
            </label>
          ))
        )}
        {f.inventory_items && <p className="field__errors"><Icon name="aviso" size={16} className="icon--linea" />{f.inventory_items.join(" ")}</p>}
      </fieldset>

      <fieldset className="pick secret-box">
        <legend>Nota de un solo uso (opcional)</legend>
        <p className="hint">
          Para algo delicado que solo deba verse una vez. Se guarda cifrada y ni tú podrás volver a leerla. Tras una entrega
          aprobada, su destinatario la podrá abrir <strong>una sola vez</strong> y durante <strong>24 horas</strong> desde que
          abra el paquete; después se borra del servidor. No es un gestor de contraseñas: guarda tus claves en un gestor.
          Con Bitwarden puedes activar su «acceso de emergencia» para esta persona; con KeePassXC (un archivo cifrado
          que guardas tú) necesitará el archivo y su contraseña maestra. Esta nota es ideal para explicarle cómo acceder
          o dónde está ese archivo, o darle una pista que solo deba ver una vez.
        </p>
        {p?.secret && !data.remove_secret && (
          <p className="muted">
            Ya hay una nota guardada: «{p.secret.label}». No se puede volver a leer; escribe una nueva para sustituirla.
          </p>
        )}
        <div className="grid-2">
          <Field label="Título de la nota" help="Por ejemplo: «Acceso al router»." errors={f.secret_label}>
            {(a) => (
              <input {...a} maxLength={80} value={data.secret_label ?? ""} onChange={(e) => setData({ ...data, secret_label: e.target.value })} />
            )}
          </Field>
        </div>
        <Field label="Contenido de la nota" help="Hasta 2000 caracteres." errors={f.secret_note}>
          {(a) => (
            <textarea
              {...a}
              rows={3}
              maxLength={2000}
              autoComplete="off"
              spellCheck={false}
              value={data.secret_note ?? ""}
              onChange={(e) => setData({ ...data, secret_note: e.target.value })}
            />
          )}
        </Field>
        {p?.secret && (
          <label className="choice">
            <input type="checkbox" checked={data.remove_secret ?? false} onChange={(e) => setData({ ...data, remove_secret: e.target.checked })} />
            Quitar la nota de este paquete
          </label>
        )}
      </fieldset>

      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Guardando…" : p ? "Guardar cambios" : "Preparar"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={props.onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
