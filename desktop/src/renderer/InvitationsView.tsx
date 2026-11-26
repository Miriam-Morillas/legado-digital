import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { ApiError, InvitationPreview, TrustedByEntry } from "../shared/types";
import { useMode } from "./mode";
import { ErrorBox, Field, formatDate, getBridge } from "./ui";

/** Para quien recibe una invitación: escribir el código, ver quién invita y responder. */
export function InvitationsView({ email }: { email: string }) {
  const mode = useMode();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [trustedBy, setTrustedBy] = useState<TrustedByEntry[] | null>(null);
  const [listError, setListError] = useState<ApiError | null>(null);

  const loadList = useCallback(async () => {
    setListError(null);
    const r = await getBridge().listTrustedBy();
    if (r.ok) setTrustedBy(r.data);
    else setListError(r.error);
  }, []);
  useEffect(() => void loadList(), [loadList]);

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError({ kind: "validation", message: "Revisa el campo marcado.", fields: { code: ["Escribe el código de la invitación."] } });
      return;
    }
    setBusy(true);
    setError(null);
    setStatus("");
    const r = await getBridge().lookupInvitation(code);
    setBusy(false);
    if (r.ok) setPreview(r.data);
    else setError(r.error);
  };

  const respond = async (accept: boolean) => {
    setBusy(true);
    const r = accept ? await getBridge().acceptInvitation(code) : await getBridge().declineInvitation(code);
    setBusy(false);
    if (r.ok) {
      setStatus(
        accept
          ? `Has aceptado la invitación de ${r.data.owner_name}. Esto no te da acceso a su legado.`
          : `Has rechazado la invitación de ${r.data.owner_name}.`,
      );
      setPreview(null);
      setCode("");
      void loadList();
    } else setError(r.error);
  };

  return (
    <section aria-labelledby="titulo-seccion">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Invitaciones recibidas
      </h1>
      <p className="intro">
        {mode === "demo" ? (
          <>
            Si alguien te ha nombrado persona de confianza, habrás recibido un código en <strong>{email}</strong>. Solo
            puedes aceptarlo con la cuenta de ese correo. En esta demo, el mensaje queda en el buzón de desarrollo del
            servidor.
          </>
        ) : (
          <>
            Si alguien te ha nombrado persona de confianza, te habrá pasado un código. Solo sirve con una cuenta de{" "}
            <strong>{email}</strong>, el correo con el que te invitó.
          </>
        )}
      </p>
      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>

      {!preview ? (
        <form className="form card" onSubmit={(e) => void lookup(e)} noValidate aria-busy={busy}>
          <ErrorBox error={error && !error.fields ? error : null} />
          <Field label="Código de invitación" required help="Tiene este aspecto: ABCD-EFGH-JKMN." errors={error?.fields?.code}>
            {(a) => <input {...a} spellCheck={false} autoComplete="off" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <div className="actions">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Comprobando…" : "Ver la invitación"}
            </button>
          </div>
        </form>
      ) : (
        <div className="card form" role="group" aria-labelledby="titulo-invitacion" data-testid="invitation-preview">
          <h2 id="titulo-invitacion">Invitación de {preview.owner_name}</h2>
          <ErrorBox error={error} />
          <dl className="details">
            {preview.relationship && (
              <div>
                <dt>Te ha descrito como</dt>
                <dd>{preview.relationship}</dd>
              </div>
            )}
            <div>
              <dt>Paquetes</dt>
              <dd>{preview.can_receive ? "Podría prepararte un paquete en el futuro" : "No ha previsto paquetes para ti"}</dd>
            </div>
            <div>
              <dt>Caduca</dt>
              <dd>{formatDate(preview.expires_at)}</dd>
            </div>
          </dl>
          <p className="hint">
            Aceptar no te da acceso a su legado: solo confirma que confías en el vínculo. Si algún día te corresponde recibir
            algo, será después de una revisión aprobada, nunca por inactividad.
          </p>
          <div className="actions">
            <button type="button" className="btn" onClick={() => void respond(true)} disabled={busy}>
              Aceptar
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => void respond(false)} disabled={busy}>
              Rechazar
            </button>
            <button type="button" className="btn btn--link" onClick={() => setPreview(null)} disabled={busy}>
              Volver
            </button>
          </div>
        </div>
      )}

      <h2 className="subhead">Personas que confían en ti</h2>
      <ErrorBox error={listError} onRetry={() => void loadList()} />
      {trustedBy && trustedBy.length === 0 && <p className="empty">Todavía no has aceptado ninguna invitación.</p>}
      {trustedBy && trustedBy.length > 0 && (
        <ul className="items" aria-label="Personas que confían en ti">
          {trustedBy.map((t) => (
            <li key={t.id} className="item" data-testid="trusted-by">
              <div className="item__main">
                <h3 className="item__name">{t.owner_name}</h3>
                <p className="item__meta">
                  {t.relationship && <span>Te describe como: {t.relationship}</span>}
                  {t.accepted_at && <span>Aceptada el {formatDate(t.accepted_at)}</span>}
                </p>
                <p className="item__date">No tienes acceso a su legado.</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
