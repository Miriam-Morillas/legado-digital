import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { ApiError, PersonInput, Projection, TrustedPerson } from "../shared/types";
import { ErrorBox, Field, focusWhenReady, formatDate, getBridge, StatCards } from "./ui";
import { Icon } from "./icons";

const EMPTY: PersonInput = { name: "", email: "", relationship: "", can_receive: false };

type Editing = { mode: "new" } | { mode: "edit"; person: TrustedPerson } | null;
type Confirm = { kind: "revoke" | "delete"; person: TrustedPerson } | null;

export function PeopleView() {
  const [people, setPeople] = useState<TrustedPerson[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [status, setStatus] = useState("");
  const [shared, setShared] = useState<{ name: string; email: string; code: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<Projection | null>(null);

  const rehearse = async (p: TrustedPerson) => {
    const r = await getBridge().previewPerson(p.id);
    if (r.ok) setPreview(r.data);
    else setStatus(`No se ha podido preparar el ensayo: ${r.error.message}`);
  };

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await getBridge().listPeople();
    if (r.ok) setPeople(r.data);
    else setLoadError(r.error);
  }, []);

  useEffect(() => void load(), [load]);

  const refocus = () => focusWhenReady(addButton);

  const act = async (person: TrustedPerson, kind: "invite" | "revoke" | "delete") => {
    setBusyId(person.id);
    setConfirm(null);
    const bridge = getBridge();
    const r =
      kind === "invite" ? await bridge.invitePerson(person.id) : kind === "revoke" ? await bridge.revokePerson(person.id) : await bridge.deletePerson(person.id);
    setBusyId(null);
    if (r.ok) {
      if (kind === "invite" && r.data && "invitation_code" in r.data && r.data.invitation_code) {
        setShared({ name: person.name, email: person.email, code: r.data.invitation_code });
      }
      setStatus(
        kind === "invite"
          ? `Invitación preparada para ${person.name}. Pásale el código que aparece arriba.`
          : kind === "revoke"
            ? `Has revocado la invitación o el vínculo con ${person.name}.`
            : `${person.name} ya no está en tu lista.`,
      );
      void load();
    } else setStatus(`No se ha podido completar: ${r.error.message}`);
    refocus();
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <div className="section-head">
        <h1 id="titulo-seccion" tabIndex={-1}>
          <span className="title-icon">
            <Icon name="personas" size={24} />
          </span>
          Personas de confianza
        </h1>
        <button ref={addButton} type="button" className="btn" onClick={() => setEditing({ mode: "new" })} disabled={editing !== null}>
          <Icon name="mas" />
          Añadir persona
        </button>
      </div>
      <p className="intro">
        Las personas a las que quieres tener al tanto de tu plan. Las invitas desde aquí y ellas aceptan desde su propia
        cuenta.
      </p>
      {people && people.length > 0 && (
        <StatCards
          label="Resumen de tus personas de confianza"
          stats={[
            { label: "Personas", value: people.length, icon: "personas" },
            { label: "Han aceptado", value: people.filter((p) => p.status === "aceptada").length, icon: "hecho" },
            { label: "Pendientes de responder", value: people.filter((p) => p.status === "invitada").length, icon: "invitaciones", warm: true },
            { label: "Pueden recibir paquetes", value: people.filter((p) => p.can_receive).length, icon: "paquete" },
          ]}
        />
      )}
      <div className="notice notice--ok" role="note">
        <p>
          <strong>Qué permite cada cosa.</strong> Ser persona de confianza <strong>no da acceso</strong> a tu legado: solo
          indica que confías en ella. «Puede recibir paquetes» es un permiso aparte. Aunque lo marques, no verá nada hasta
          que prepares un paquete para ella y se apruebe una entrega tras una revisión.
        </p>
      </div>

      {shared && <InvitationCodePanel {...shared} onClose={() => setShared(null)} />}
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      {editing && (
        <PersonForm
          key={editing.mode === "edit" ? editing.person.id : "nueva"}
          person={editing.mode === "edit" ? editing.person : null}
          onCancel={() => {
            setEditing(null);
            refocus();
          }}
          onSaved={(p, wasNew) => {
            setEditing(null);
            setStatus(wasNew ? `${p.name} añadida. Cuando quieras, envíale la invitación.` : `Cambios guardados en ${p.name}.`);
            void load();
            refocus();
          }}
        />
      )}

      {preview && <Rehearsal data={preview} onClose={() => setPreview(null)} />}

      <ErrorBox error={loadError} onRetry={() => void load()} />
      {people === null && !loadError && (
        <p className="muted" role="status">
          Cargando tus personas de confianza…
        </p>
      )}
      {people && people.length === 0 && (
        <div className="empty">
          <p>
            <strong>Todavía no has añadido a nadie.</strong>
          </p>
          <p>Empieza por una o dos personas cercanas. Añadirlas no les envía nada hasta que pulses «Enviar invitación».</p>
        </div>
      )}
      {people && people.length > 0 && (
        <ul className="items" aria-label="Personas de confianza">
          {people.map((p) => (
            <li key={p.id} className="item" data-testid="person">
              <div className="item__main">
                <h2 className="item__name">{p.name}</h2>
                <p className="item__meta">
                  {p.relationship && <span>{p.relationship}</span>}
                  <span className={`tag tag--persona-${p.status}`}>{p.status_label}</span>
                  <span>{p.can_receive ? "Puede recibir paquetes" : "No recibe paquetes"}</span>
                </p>
                <p className="item__url">{p.email}</p>
                <p className="item__date">{statusHelp(p)}</p>
              </div>
              {confirm?.person.id === p.id ? (
                <div className="confirm" role="group" aria-label={`Confirmar: ${p.name}`}>
                  <p>
                    {confirm.kind === "revoke"
                      ? `¿Revocar a ${p.name}? El código pendiente dejará de valer y se deshará el vínculo. Podrás invitarla de nuevo.`
                      : `¿Eliminar a ${p.name} de tus personas de confianza? No se puede deshacer.`}
                  </p>
                  <button type="button" className="btn btn--danger" onClick={() => void act(p, confirm.kind)} autoFocus>
                    {confirm.kind === "revoke" ? "Sí, revocar" : "Sí, eliminar"}
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => setConfirm(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <div className="item__actions">
                  {p.status !== "aceptada" && (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => void act(p, "invite")}
                      disabled={busyId === p.id}
                      aria-label={`${p.status === "invitada" ? "Reenviar invitación a" : "Enviar invitación a"} ${p.name}`}
                    >
                      {p.status === "invitada" ? "Reenviar invitación" : "Enviar invitación"}
                    </button>
                  )}
                  {(p.status === "invitada" || p.status === "aceptada") && (
                    <button type="button" className="btn btn--danger-quiet" onClick={() => setConfirm({ kind: "revoke", person: p })} aria-label={`Revocar a ${p.name}`}>
                      Revocar
                    </button>
                  )}
                  <button type="button" className="btn btn--secondary" onClick={() => void rehearse(p)} aria-label={`Ver lo que recibiría ${p.name}`}>
                    Ver lo que recibiría
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setEditing({ mode: "edit", person: p })}
                    disabled={editing !== null}
                    aria-label={`Editar ${p.name}`}
                  >
                    Editar
                  </button>
                  <button type="button" className="btn btn--danger-quiet" onClick={() => setConfirm({ kind: "delete", person: p })} aria-label={`Eliminar a ${p.name}`}>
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

function statusHelp(p: TrustedPerson): string {
  switch (p.status) {
    case "sin_invitar":
      return "Aún no le has enviado la invitación.";
    case "invitada":
      return "Tiene que aceptar desde su cuenta, con este mismo correo. El código caduca en 14 días.";
    case "aceptada":
      return `Aceptó${p.responded_at ? ` el ${formatDate(p.responded_at)}` : ""}. No tiene acceso a tu legado.`;
    case "rechazada":
      return "Rechazó la invitación. Puedes enviarle otra si os ponéis de acuerdo.";
    case "revocada":
      return "La revocaste. Puedes volver a invitarla.";
  }
}

function PersonForm(props: { person: TrustedPerson | null; onCancel: () => void; onSaved: (p: TrustedPerson, wasNew: boolean) => void }) {
  const p = props.person;
  const [data, setData] = useState<PersonInput>(p ? { name: p.name, email: p.email, relationship: p.relationship, can_receive: p.can_receive } : EMPTY);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const emailLocked = p !== null && (p.status === "invitada" || p.status === "aceptada");

  useEffect(() => first.current?.focus(), []);
  const set = <K extends keyof PersonInput>(key: K, value: PersonInput[K]) => setData((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing: Record<string, string[]> = {};
    if (!data.name.trim()) missing.name = ["Escribe un nombre."];
    if (!data.email.trim()) missing.email = ["Escribe un correo."];
    if (Object.keys(missing).length) {
      setError({ kind: "validation", message: "Revisa los campos marcados.", fields: missing });
      return;
    }
    setBusy(true);
    setError(null);
    const changes: Partial<PersonInput> = { ...data };
    if (emailLocked) delete changes.email;
    const r = p ? await getBridge().updatePerson(p.id, changes) : await getBridge().createPerson(data);
    setBusy(false);
    if (r.ok) props.onSaved(r.data, !p);
    else setError(r.error);
  };

  const f = error?.fields ?? {};
  return (
    <form
      className="form card form--panel"
      onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => e.key === "Escape" && props.onCancel()}
      noValidate
      aria-labelledby="titulo-formulario"
      aria-busy={busy}
    >
      <h2 id="titulo-formulario">{p ? `Editar a ${p.name}` : "Añadir una persona de confianza"}</h2>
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
        <Field label="Relación" help="Por ejemplo: hija, amigo, pareja." errors={f.relationship}>
          {(a) => <input {...a} maxLength={80} value={data.relationship} onChange={(e) => set("relationship", e.target.value)} />}
        </Field>
      </div>
      <Field
        label="Correo"
        required
        help={
          emailLocked
            ? "No se puede cambiar mientras haya una invitación enviada o aceptada. Revócala antes si te has equivocado."
            : "La invitación solo podrá aceptarla una cuenta con este correo."
        }
        errors={f.email}
      >
        {(a) => <input {...a} type="email" maxLength={254} value={data.email} readOnly={emailLocked} onChange={(e) => set("email", e.target.value)} />}
      </Field>
      <label className="choice choice--block">
        <input type="checkbox" checked={data.can_receive} onChange={(e) => set("can_receive", e.target.checked)} />
        <span>
          <strong>Puede recibir paquetes.</strong> Podrás prepararle un paquete con documentos o mensajes. Solo lo recibiría
          tras una revisión aprobada, nunca por inactividad.
        </span>
      </label>
      <div className="actions">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Guardando…" : p ? "Guardar cambios" : "Añadir"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={props.onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** D01: ensayo privado. Una vista para el titular: no da acceso, no envía nada y no cambia ningún estado. */
function Rehearsal({ data, onClose }: { data: Projection; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="card preview" role="region" aria-labelledby="titulo-ensayo" data-testid="rehearsal">
      <h3 id="titulo-ensayo" ref={heading} tabIndex={-1}>
        Ensayo: lo que recibiría {data.person.name}
      </h3>
      <p className="hint">
        Es solo una vista para ti. {data.person.name} no tiene acceso a nada de esto, no se le envía nada y no cambia
        ningún estado. Solo lo recibiría tras una revisión aprobada.
      </p>
      {!data.would_receive_now && data.reason && <p className="notice notice--error">Ahora mismo no recibiría nada: {data.reason}</p>}
      {data.packages.length === 0 ? (
        <p className="muted">No le has preparado ningún paquete.</p>
      ) : (
        data.packages.map((p, n) => (
          <div key={n}>
            <h4>«{p.title}»</h4>
            {p.message ? <blockquote className="message">{p.message}</blockquote> : <p className="muted">Sin mensaje.</p>}
            {p.secret_label && <p>Nota de un solo uso: «{p.secret_label}» <span className="muted">(contenido oculto)</span></p>}
            <ul>
              {p.documents.map((d) => (
                <li key={d.id}>
                  Documento: {d.title} <span className="muted">({d.kind_label})</span>
                </li>
              ))}
              {p.instructions.map((i, k) => (
                <li key={k}>
                  Instrucciones: {i.name} <span className="muted">({i.action_label})</span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={onClose}>
          Cerrar el ensayo
        </button>
      </div>
    </div>
  );
}

/** Sin correo: quien invita ve el código y se lo pasa a la persona por su cuenta (en mano, por mensaje…). */
function InvitationCodePanel(props: { name: string; email: string; code: string; onClose: () => void }) {
  const [status, setStatus] = useState("");
  const message =
    `Hola, ${props.name}: te he añadido como persona de confianza en Legado Digital. ` +
    `Para aceptarlo, crea una cuenta con este correo (${props.email}) y escribe este código en «Invitaciones recibidas»: ${props.code}. ` +
    "Aceptar no te da acceso a nada de mi legado.";
  const save = async () => {
    const r = await getBridge().saveTextFile(`invitacion-${props.name}`, message);
    setStatus(r.ok ? (r.data.saved ? "Mensaje guardado como .txt." : "No se ha guardado.") : `No se ha podido guardar: ${r.error.message}`);
  };
  return (
    <div className="card invite-code" role="region" aria-labelledby="titulo-codigo-invitacion" data-testid="invitation-code">
      <h2 id="titulo-codigo-invitacion">Código de invitación para {props.name}</h2>
      <p className="recovery__code">
        <code>{props.code}</code>
      </p>
      <p>
        Pásaselo como prefieras (en persona, por mensaje…). Solo sirve con una cuenta creada con <strong>{props.email}</strong>,
        caduca en 14 días y aceptar no le da acceso a nada de tu legado.
      </p>
      <p className="hint">Mensaje sugerido: «{message}»</p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
      <div className="actions">
        <button type="button" className="btn btn--secondary" onClick={() => void save()}>
          Guardar el mensaje como .txt
        </button>
        <button type="button" className="btn btn--secondary" onClick={props.onClose}>
          Hecho
        </button>
      </div>
    </div>
  );
}
