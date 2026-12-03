import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { ApiError, DocumentItem, DocumentMeta } from "../shared/types";
import { ErrorBox, Field, focusWhenReady, formatDate, getBridge, StatCards } from "./ui";
import { Icon } from "./icons";

type Confirm = DocumentItem | null;

export function DocumentsView() {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await getBridge().listDocuments();
    if (r.ok) setDocs(r.data);
    else setLoadError(r.error);
  }, []);
  useEffect(() => void load(), [load]);

  const refocus = () => focusWhenReady(addButton);

  const download = async (doc: DocumentItem) => {
    setBusyId(doc.id);
    setStatus("");
    const r = await getBridge().downloadDocument(doc.id);
    setBusyId(null);
    if (r.ok) setStatus(r.data.saved ? `«${doc.title}» guardado en tu equipo. Esa copia ya no está cifrada: guárdala en un lugar seguro.` : "Descarga cancelada.");
    else setStatus(`No se ha podido descargar: ${r.error.message}`);
  };

  const remove = async (doc: DocumentItem) => {
    setConfirm(null);
    setBusyId(doc.id);
    const r = await getBridge().deleteDocument(doc.id);
    setBusyId(null);
    if (r.ok || r.error.kind === "not_found") {
      setStatus(`«${doc.title}» eliminado del servidor.`);
      void load();
    } else setStatus(`No se ha podido eliminar: ${r.error.message}`);
    refocus();
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <div className="section-head">
        <h1 id="titulo-seccion" tabIndex={-1}>
          <span className="title-icon">
            <Icon name="documentos" size={24} />
          </span>
          Documentos
        </h1>
        <button ref={addButton} type="button" className="btn" onClick={() => setUploading(true)} disabled={uploading || editing !== null}>
          <Icon name="subir" />
          Subir documento
        </button>
      </div>
      <p className="intro">
        Guarda aquí los documentos que quieras dejar preparados: PDF, TXT, JPG o PNG de hasta 20 MB.
      </p>
      {docs && docs.length > 0 && (
        <StatCards
          label="Resumen de tus documentos"
          stats={[
            { label: "Documentos", value: docs.length, icon: "documentos" },
            { label: "Espacio ocupado", value: formatSize(docs.reduce((n, d) => n + d.size, 0)), icon: "subir" },
            { label: "Último añadido", value: formatDate(docs[0].created_at), icon: "calendario" },
          ]}
        />
      )}
      <div className="notice notice--ok" role="note">
        <p>
          <strong>Cómo se protegen.</strong> El servidor los guarda cifrados (AES-256-GCM) y las claves están separadas de
          los archivos y de la base de datos. Es cifrado en el servidor: el servicio puede descifrarlos para entregártelos a
          ti, o a quien autorices tras una revisión aprobada. No es cifrado de extremo a extremo.
        </p>
      </div>

      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      {uploading && (
        <UploadForm
          onCancel={() => {
            setUploading(false);
            refocus();
          }}
          onDone={(doc) => {
            setUploading(false);
            setStatus(`«${doc.title}» subido y guardado cifrado.`);
            void load();
            refocus();
          }}
        />
      )}
      {editing && (
        <EditForm
          doc={editing}
          onCancel={() => {
            setEditing(null);
            refocus();
          }}
          onDone={(doc) => {
            setEditing(null);
            setStatus(`Cambios guardados en «${doc.title}».`);
            void load();
            refocus();
          }}
        />
      )}

      <ErrorBox error={loadError} onRetry={() => void load()} />
      {docs === null && !loadError && (
        <p className="muted" role="status">
          Cargando tus documentos…
        </p>
      )}
      {docs && docs.length === 0 && (
        <div className="empty">
          <p>
            <strong>Todavía no has subido ningún documento.</strong>
          </p>
          <p>Por ejemplo: un PDF con instrucciones, una foto que quieras dejar a alguien o una carta en texto.</p>
        </div>
      )}
      {docs && docs.length > 0 && (
        <ul className="items" aria-label="Documentos">
          {docs.map((d) => (
            <li key={d.id} className="item" data-testid="document">
              <div className="item__main">
                <h2 className="item__name">{d.title}</h2>
                <p className="item__meta">
                  <span className="tag tag--doc">{d.kind_label}</span>
                  <span>{formatSize(d.size)}</span>
                  <span>Subido el {formatDate(d.created_at)}</span>
                  <span>
                    <Icon name="candado" size={16} className="icon--linea" />
                    Cifrado
                  </span>
                </p>
                {d.description && <p className="item__text">{d.description}</p>}
                <p className="item__url">{d.original_name}</p>
              </div>
              {confirm?.id === d.id ? (
                <div className="confirm" role="group" aria-label={`Confirmar eliminación de ${d.title}`}>
                  <p>¿Eliminar «{d.title}» del servidor? No se puede deshacer.</p>
                  <button type="button" className="btn btn--danger" onClick={() => void remove(d)} autoFocus>
                    Sí, eliminar
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setConfirm(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <div className="item__actions">
                  <button type="button" className="btn btn--secondary" onClick={() => void download(d)} disabled={busyId === d.id} aria-label={`Descargar ${d.title}`}>
                    {busyId === d.id ? "Descargando…" : "Descargar"}
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setEditing(d)} disabled={editing !== null || uploading} aria-label={`Editar ${d.title}`}>
                    Editar
                  </button>
                  <button type="button" className="btn btn--danger-quiet" onClick={() => setConfirm(d)} aria-label={`Eliminar ${d.title}`}>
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

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("es-ES", { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
}

function UploadForm({ onCancel, onDone }: { onCancel: () => void; onDone: (d: DocumentItem) => void }) {
  const [meta, setMeta] = useState<DocumentMeta>({ title: "", description: "" });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await getBridge().uploadDocument(meta);
    setBusy(false);
    if (!r.ok) setError(r.error);
    else if (r.data) onDone(r.data);
  };

  const f = error?.fields ?? {};
  return (
    <form className="form card form--panel" onSubmit={(e) => void submit(e)} onKeyDown={(e) => e.key === "Escape" && onCancel()} noValidate aria-labelledby="titulo-subida" aria-busy={busy}>
      <h2 id="titulo-subida">Subir un documento</h2>
      <ErrorBox error={error && !error.fields ? error : null} />
      {f.file && (
        <p className="notice notice--error" role="alert">
          <Icon name="aviso" size={16} className="icon--linea" />
          {f.file.join(" ")}
        </p>
      )}
      <Field label="Título" help="Opcional. Si lo dejas vacío, se usa el nombre del archivo." errors={f.title}>
        {(a) => <input {...a} ref={first} maxLength={120} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />}
      </Field>
      <Field label="Descripción" help="Opcional. Para qué sirve o a quién va dirigido." errors={f.description}>
        {(a) => <textarea {...a} rows={3} maxLength={1000} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Subiendo y cifrando…" : "Elegir archivo y subir"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function EditForm({ doc, onCancel, onDone }: { doc: DocumentItem; onCancel: () => void; onDone: (d: DocumentItem) => void }) {
  const [meta, setMeta] = useState<DocumentMeta>({ title: doc.title, description: doc.description });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!meta.title.trim()) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: { title: ["Escribe un título."] } });
      return;
    }
    setBusy(true);
    const r = await getBridge().updateDocument(doc.id, meta);
    setBusy(false);
    if (r.ok) onDone(r.data);
    else setError(r.error);
  };

  return (
    <form className="form card form--panel" onSubmit={(e) => void submit(e)} onKeyDown={(e) => e.key === "Escape" && onCancel()} noValidate aria-labelledby="titulo-edicion" aria-busy={busy}>
      <h2 id="titulo-edicion">Editar «{doc.title}»</h2>
      <p className="hint">Puedes cambiar el título y la descripción. El archivo guardado no cambia.</p>
      <ErrorBox error={error && !error.fields ? error : null} />
      <Field label="Título" required errors={error?.fields?.title}>
        {(a) => <input {...a} ref={first} maxLength={120} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />}
      </Field>
      <Field label="Descripción" errors={error?.fields?.description}>
        {(a) => <textarea {...a} rows={3} maxLength={1000} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} />}
      </Field>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Guardando…" : "Guardar cambios"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
