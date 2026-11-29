import { useCallback, useEffect, useRef, useState } from "react";

import brand from "../../../config/brand.json";
import icon from "../../../design/icons/icon.png";
import type { AppInfo, AuthState, User } from "../shared/types";
import { AuthScreen } from "./AuthScreen";
import { ConnectionBadge, ConnectionCard, type ConnectionView } from "./ConnectionCard";
import { LockScreen } from "./LockScreen";
import { ModeContext, type AppMode } from "./mode";
import { Workspace } from "./Workspace";

/** Cada cuánto se vuelve a comprobar el servidor para detectar desconexiones. */
const RECHECK_MS = 15_000;

export function App() {
  const bridge = window.legado;
  const [conn, setConn] = useState<ConnectionView>({ phase: "checking" });
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  // Se recuerda el último modo conocido para no cambiar los textos si se pierde la conexión un momento.
  const [mode, setMode] = useState<AppMode | null>(null);
  const inFlight = useRef(false);

  const check = useCallback(async () => {
    if (!bridge || inFlight.current) return;
    inFlight.current = true;
    setConn((v) => ({ phase: "checking", previous: v.phase === "done" ? v.status : v.previous }));
    try {
      const status = await bridge.checkBackend();
      setConn({ phase: "done", status, at: new Date() });
      if (status.kind === "ok") setMode(status.mode);
    } catch {
      setConn({
        phase: "done",
        at: new Date(),
        status: { kind: "unreachable", url: "", message: "La app no ha podido hacer la comprobación. Ciérrala y vuelve a abrirla." },
      });
    } finally {
      inFlight.current = false;
    }
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return;
    void bridge.appInfo().then(setInfo, () => setInfo(null));
    void check();
  }, [bridge, check]);

  const connected = conn.phase === "done" ? conn.status.kind === "ok" : conn.previous?.kind === "ok";

  // Comprobación periódica: cada 15 s si hay conexión; cada 3 s si no (por ejemplo, mientras arranca el servidor).
  useEffect(() => {
    if (!bridge) return;
    const timer = window.setInterval(() => void check(), connected ? RECHECK_MS : 3_000);
    return () => window.clearInterval(timer);
  }, [bridge, check, connected]);

  // Al conectar (o reconectar sin una sesión confirmada) se pregunta al proceso principal por la sesión guardada.
  useEffect(() => {
    if (!bridge || !connected || (auth && auth.state !== "unverified")) return;
    let cancelled = false;
    void bridge.authState().then(
      (state) => !cancelled && setAuth(state),
      () => !cancelled && setAuth({ state: "signed_out", persistence: "memory_only" }),
    );
    return () => {
      cancelled = true;
    };
  }, [bridge, connected, auth]);

  const signedIn = (user: User) => setAuth((a) => ({ state: "signed_in", user, persistence: a?.persistence ?? "memory_only" }));
  const signedOut = () => {
    setLocked(null);
    setAuth((a) => ({ state: "signed_out", persistence: a?.persistence ?? "memory_only" }));
  };

  const inWorkspace = auth?.state === "signed_in";

  // Bloqueo: tras un rato sin usar la app, al bloquear Windows o a petición. Mientras dura, el área de trabajo
  // no se monta (no queda información a la vista).
  const [locked, setLocked] = useState<null | "inactividad" | "sistema" | "manual">(null);
  const lockAfter = info?.lockAfterSeconds ?? 600;
  const seenSystemLocks = useRef<number | null>(null);
  useEffect(() => {
    if (!inWorkspace || locked) return;
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    events.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last >= lockAfter * 1000) return setLocked("inactividad");
      void bridge?.systemLockCount().then((n) => {
        if (seenSystemLocks.current !== null && n > seenSystemLocks.current) setLocked("sistema");
        seenSystemLocks.current = n;
      });
    }, Math.min(5000, Math.max(500, (lockAfter * 1000) / 4)));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touch));
      window.clearInterval(timer);
    };
  }, [bridge, inWorkspace, locked, lockAfter]);
  const showBadge = bridge && (connected || inWorkspace);

  return (
    <ModeContext.Provider value={mode ?? "real"}>
    <div className="shell">
      <a className="skip" href="#contenido">
        Saltar al contenido
      </a>
      <header className="topbar">
        <img src={icon} alt="" width={36} height={36} />
        <span className="topbar__name">{brand.name}</span>
        {/* La búsqueda general la coloca aquí el área de trabajo del titular (portal), solo con la sesión abierta. */}
        <div className="topbar__search" id="hueco-busqueda" hidden={!(inWorkspace && !locked)} />
        {showBadge && <ConnectionBadge view={conn} onRetry={check} />}
      </header>

      {!bridge ? (
        <main className="content" id="contenido">
          <MissingBridge />
        </main>
      ) : inWorkspace && locked ? (
        <LockScreen user={auth.user} reason={locked} onUnlocked={() => setLocked(null)} onSignedOut={signedOut} />
      ) : inWorkspace ? (
        <Workspace
          user={auth.user}
          persistence={auth.persistence}
          connected={connected}
          onSignedOut={signedOut}
          onUserChanged={signedIn}
          onLock={() => setLocked("manual")}
        />
      ) : !connected ? (
        <main className="content" id="contenido">
          <h1>Conexión con el servidor</h1>
          <p className="intro">
            La app guarda y consulta tu información a través del servidor de {brand.name}. Sin conexión no se puede entrar.
          </p>
          <ConnectionCard view={conn} onRetry={check} />
        </main>
      ) : !auth || auth.state === "unverified" ? (
        <main className="content" id="contenido">
          <p className="muted" role="status">
            {auth?.state === "unverified" ? auth.message : "Comprobando tu sesión…"}
          </p>
        </main>
      ) : (
        <AuthScreen persistence={auth.persistence} onSignedIn={signedIn} />
      )}

      <footer className="footer">
        <p>
          {mode === "demo"
            ? "Versión de demostración con datos ficticios. No es un servicio contratable ni sustituye un testamento."
            : mode === "real"
              ? "No sustituye un testamento ni es asesoramiento jurídico. Los pagos y la comprobación de un fallecimiento son simulaciones."
              : "No sustituye un testamento ni es asesoramiento jurídico."}
        </p>
        {info && (
          <p className="footer__meta">
            {info.name} · {platformName(info.platform)}
          </p>
        )}
      </footer>
    </div>
    </ModeContext.Provider>
  );
}

function MissingBridge() {
  return (
    <section className="card card--http_error" role="alert">
      <h2>La app no se ha iniciado correctamente</h2>
      <p>Falta el puente seguro con el proceso principal. Cierra la app y vuelve a abrirla.</p>
    </section>
  );
}

function platformName(platform: string): string {
  return { win32: "Windows", linux: "Linux", darwin: "macOS" }[platform] ?? platform;
}
