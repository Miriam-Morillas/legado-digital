import { useId, useState, type InputHTMLAttributes, type ReactNode, type RefObject } from "react";

import type { ApiError, LegadoBridge } from "../shared/types";
import { Icon, type IconName } from "./icons";

export function getBridge(): LegadoBridge {
  // App.tsx solo monta las pantallas con datos si el puente existe.
  return window.legado as LegadoBridge;
}

/** Campo de formulario accesible: etiqueta, ayuda y errores enlazados con aria-describedby. */
export function Field(props: {
  label: string;
  required?: boolean;
  help?: ReactNode;
  errors?: string[];
  children: (attrs: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean; required?: boolean }) => ReactNode;
}) {
  const id = useId();
  const helpId = props.help ? `${id}-ayuda` : undefined;
  const errorId = props.errors?.length ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field${errorId ? " field--error" : ""}`}>
      <label htmlFor={id}>
        {props.label}
        {props.required && <span className="field__req"> (obligatorio)</span>}
      </label>
      {props.children({ id, "aria-describedby": describedBy, "aria-invalid": errorId ? true : undefined, required: props.required })}
      {props.help && (
        <p className="field__help" id={helpId}>
          {props.help}
        </p>
      )}
      {errorId && (
        <p className="field__errors" id={errorId}>
          <Icon name="aviso" size={16} className="icon--linea" />
          {props.errors!.join(" ")}
        </p>
      )}
    </div>
  );
}

/**
 * Devuelve el foco a un control cuando de verdad puede recibirlo (por ejemplo, «Añadir…» vuelve a estar activo al
 * cerrarse el formulario). Un setTimeout(0) llegaba a veces antes del renderizado y el foco se perdía en <body>.
 */
export function focusWhenReady(ref: RefObject<HTMLElement | null>, tries = 30): void {
  const attempt = (left: number) => {
    const el = ref.current;
    if (el && el.isConnected && !(el as HTMLButtonElement).disabled) {
      el.focus();
      if (document.activeElement === el) return;
    }
    if (left > 0) requestAnimationFrame(() => attempt(left - 1));
  };
  requestAnimationFrame(() => attempt(tries));
}

/** Mensaje de error general, anunciado por los lectores de pantalla. No depende solo del color. */
export function ErrorBox({ error, onRetry }: { error: ApiError | string | null; onRetry?: () => void }) {
  if (!error) return null;
  const message = typeof error === "string" ? error : error.message;
  return (
    <div className="notice notice--error" role="alert">
      <p>
        <strong>No se ha podido completar. </strong>
        {message}
      </p>
      {onRetry && (
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          Volver a intentarlo
        </button>
      )}
    </div>
  );
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("es-ES", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Campo de contraseña con «Mostrar» / «Ocultar». El botón no envía el formulario, indica su estado (aria-pressed) y
 * queda después del campo en el orden de tabulación. Recibe los atributos de <Field> (id, aria-describedby…).
 */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password">
      <input {...props} type={visible ? "text" : "password"} spellCheck={false} autoCapitalize="off" />
      <button
        type="button"
        className="password__toggle"
        aria-pressed={visible}
        aria-controls={props.id}
        aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? "Ocultar" : "Mostrar"}
      </button>
    </div>
  );
}

/** Tarjetas con cifras bajo el título de un apartado (estilo de las capturas de clase). Solo datos ya cargados. */
export type Stat = { label: string; value: string | number; icon: IconName; warm?: boolean };

export function StatCards({ stats, label }: { stats: readonly Stat[]; label: string }) {
  return (
    <ul className="stats" aria-label={label}>
      {stats.map((s) => (
        <li key={s.label} className="stat">
          <span className={`stat__icon${s.warm ? " stat__icon--calido" : ""}`} aria-hidden="true">
            <Icon name={s.icon} size={20} />
          </span>
          <span className="stat__body">
            <span className="stat__value">{s.value}</span>
            <span className="stat__label">{s.label}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
