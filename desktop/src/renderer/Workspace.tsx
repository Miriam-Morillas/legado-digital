import { useEffect, useRef, useState } from "react";

import type { Persistence, User } from "../shared/types";
import { AccountView } from "./AccountView";
import { ActivityView } from "./ActivityView";
import { AlertsView } from "./AlertsView";
import { DocumentsView } from "./DocumentsView";
import { GuidanceView } from "./GuidanceView";
import { HelpView } from "./HelpView";
import { LegacyView } from "./LegacyView";
import { InsurerView } from "./InsurerView";
import { InvitationsView } from "./InvitationsView";
import { PeopleView } from "./PeopleView";
import { ReceivedView } from "./ReceivedView";
import { ReviewView } from "./ReviewView";
import { ServiceView } from "./ServiceView";
import { ErrorBox, getBridge } from "./ui";

const SECTIONS = [
  { id: "legado", label: "Mi legado" },
  { id: "personas", label: "Personas de confianza" },
  { id: "documentos", label: "Documentos" },
  { id: "actividad", label: "Actividad" },
] as const;
/** Opciones secundarias (SPEC D-06), agrupadas por su propósito para que el menú se entienda de un vistazo. */
type NavItem = { id: string; label: string };
type NavGroup = { title: string; items: readonly NavItem[] };
const SECONDARY_GROUPS: readonly NavGroup[] = [
  { title: "Lo que recibes", items: [{ id: "recibidos", label: "Paquetes recibidos" }, { id: "invitaciones", label: "Invitaciones recibidas" }] },
  { title: "Orientación y seguridad", items: [{ id: "orientacion", label: "Necesito orientación" }, { id: "avisos", label: "Avisos de seguridad" }] },
  { title: "Tu cuenta", items: [{ id: "cuenta", label: "Mi cuenta" }, { id: "servicio", label: "Servicio y exportación" }, { id: "ayuda", label: "Ayuda" }] },
];
/** Revisora y aseguradora: su pantalla de trabajo y, después, los mismos grupos de ayuda y cuenta. */
const OTHER_GROUPS: readonly NavGroup[] = [
  { title: "Orientación y seguridad", items: [{ id: "orientacion", label: "Necesito orientación" }, { id: "avisos", label: "Avisos de seguridad" }] },
  { title: "Tu cuenta", items: [{ id: "cuenta", label: "Mi cuenta" }, { id: "ayuda", label: "Ayuda" }] },
];
type SectionId = string;

const ROLE_LABELS: Record<User["role"], string> = {
  titular: "Titular",
  revisor: "Revisión (demo)",
  aseguradora: "Aseguradora (demo)",
};

export function Workspace(props: {
  user: User;
  persistence: Persistence;
  connected: boolean;
  onSignedOut: () => void;
  onUserChanged: (user: User) => void;
  onLock: () => void;
}) {
  const { user } = props;
  const [section, setSection] = useState<SectionId>(user.role === "titular" ? "legado" : "principal");
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const main = useRef<HTMLElement>(null);
  // Ventana estrecha: el menú se repliega y se abre con «Menú». Elegir una sección o pulsar Escape lo cierra.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const go = (id: string) => {
    setSection(id);
    setMenuOpen(false);
  };
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    main.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [section]);

  const logout = async () => {
    setLeaving(true);
    const r = await getBridge().logout();
    setLeaving(false);
    if (!r.ok) setLogoutError(r.error.message);
    props.onSignedOut();
  };

  return (
    <div className="workspace">
      <nav className={`sidebar${menuOpen ? " sidebar--open" : ""}`} id="menu-lateral" aria-label="Apartados">
        {user.role === "titular" ? (
          <>
            <ul>
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="sidebar__link"
                    aria-current={section === s.id ? "page" : undefined}
                    onClick={() => go(s.id)}
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
            <NavGroups groups={SECONDARY_GROUPS} section={section} onSelect={go} />
          </>
        ) : (
          <>
            <ul>
              <li>
                <button
                  type="button"
                  className="sidebar__link"
                  aria-current={section === "principal" ? "page" : undefined}
                  onClick={() => go("principal")}
                >
                  {user.role === "revisor" ? "Casos de revisión" : "Servicios"}
                </button>
              </li>
            </ul>
            <NavGroups groups={OTHER_GROUPS} section={section} onSelect={go} />
            <p className="sidebar__note">
              {user.role === "revisor"
                ? "Cuenta de revisión: solo ve los datos mínimos de cada caso."
                : "Cuenta de aseguradora: solo ve la referencia y el estado de los servicios de su organización."}
            </p>
          </>
        )}
        <div className="sidebar__account">
          <p className="sidebar__user" data-testid="current-user">
            {user.display_name}
            <span className="sidebar__role">{ROLE_LABELS[user.role]}</span>
          </p>
          <div className="sidebar__actions">
            <button type="button" className="btn btn--secondary" onClick={props.onLock} title="La app pedirá tu contraseña para seguir">
              Bloquear ahora
            </button>
            <button type="button" className="btn btn--link sidebar__logout" onClick={() => void logout()} disabled={leaving}>
              {leaving ? "Cerrando…" : "Cerrar sesión"}
            </button>
          </div>
          {props.persistence === "memory_only" && (
            <p className="sidebar__hint">La sesión no se guardará al cerrar la app: no hay almacén seguro disponible.</p>
          )}
        </div>
      </nav>

      <main className="workspace__main" id="contenido" ref={main}>
        <button
          ref={menuButton}
          type="button"
          className="btn btn--secondary menu-toggle"
          aria-expanded={menuOpen}
          aria-controls="menu-lateral"
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span aria-hidden="true">☰</span> Menú
        </button>
        <div className="workspace__inner">
        {!props.connected && (
          <div className="notice notice--error" role="alert">
            <p>
              <strong>Sin conexión con el servidor.</strong> Lo que ves puede no estar al día y los cambios no se guardarán
              hasta que vuelva la conexión.
            </p>
          </div>
        )}
        {logoutError && <ErrorBox error={logoutError} />}
        {section === "cuenta" ? (
          <AccountView onUserChanged={props.onUserChanged} onSignedOut={props.onSignedOut} />
        ) : section === "orientacion" ? (
          <GuidanceView />
        ) : section === "avisos" ? (
          <AlertsView />
        ) : section === "ayuda" ? (
          <HelpView role={user.role} />
        ) : user.role === "revisor" ? (
          <ReviewView />
        ) : user.role === "aseguradora" ? (
          <InsurerView />
        ) : section === "legado" ? (
          <LegacyView onGo={setSection} />
        ) : section === "actividad" ? (
          <ActivityView />
        ) : section === "personas" ? (
          <PeopleView />
        ) : section === "invitaciones" ? (
          <InvitationsView email={user.email} />
        ) : section === "recibidos" ? (
          <ReceivedView />
        ) : section === "servicio" ? (
          <ServiceView />
        ) : (
          <DocumentsView />
        )}
        </div>
      </main>
    </div>
  );
}

function NavGroups(props: { groups: readonly NavGroup[]; section: string; onSelect: (id: string) => void }) {
  return (
    <>
      {props.groups.map((g) => {
        const id = `grupo-${g.title.normalize("NFD").replace(/[^a-zA-Z]+/g, "-").toLowerCase()}`;
        return (
          <div key={g.title} className="sidebar__group">
            <p className="sidebar__group-title" id={id}>
              {g.title}
            </p>
            <ul aria-labelledby={id}>
              {g.items.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="sidebar__link sidebar__link--secondary"
                    aria-current={props.section === i.id ? "page" : undefined}
                    onClick={() => props.onSelect(i.id)}
                  >
                    {i.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}
