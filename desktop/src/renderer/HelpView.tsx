import type { User } from "../shared/types";
import { useMode } from "./mode";

/** «Ayuda» (SPEC D-06): qué es la demo, qué hace cada apartado y qué está simulado. Texto fijo, sin conexión. */
export function HelpView({ role }: { role: User["role"] }) {
  const mode = useMode();
  return (
    <section aria-labelledby="titulo-seccion" className="help">
      <h1 id="titulo-seccion" tabIndex={-1}>
        Ayuda
      </h1>
      <p className="intro">Para qué sirve cada parte de la app, qué está simulado y cómo usarla con el teclado.</p>
      <div className="notice" role="note">
        <p>
          {mode === "demo" ? (
            <>
              <strong>Es una demostración con datos ficticios.</strong> No uses datos reales.
            </>
          ) : (
            <>
              <strong>Tu información se guarda en el servidor de esta instalación</strong>, que funciona en tu equipo y
              no en internet: haz copias de seguridad y guarda bien tu código de recuperación.
            </>
          )}{" "}
          No es un testamento ni asesoramiento jurídico, y no transfiere bienes ni cuentas.
        </p>
      </div>

      {role === "titular" && (
        <>
          <h2>Los cuatro apartados</h2>
          <dl className="details">
            <div>
              <dt>Mi legado</dt>
              <dd>
                Tu inventario de cuentas, servicios y bienes digitales, con lo que quieres que se haga con cada uno. En
                «Paquetes» preparas lo que recibiría cada persona, y en «Preparación» ves lo que conviene completar.
              </dd>
            </div>
            <div>
              <dt>Personas de confianza</dt>
              <dd>
                Quién podría recibir tus paquetes. Aceptar una invitación no da acceso a nada: solo se recibe tras una
                revisión aprobada. Con «Ver lo que recibiría» compruebas qué vería cada una.
              </dd>
            </div>
            <div>
              <dt>Documentos</dt>
              <dd>Archivos PDF, PNG, JPG o de texto, de hasta 20 MB. Se guardan cifrados en el servidor.</dd>
            </div>
            <div>
              <dt>Actividad</dt>
              <dd>
                El botón «Estoy bien» confirma que sigues ahí. Si no respondes, primero llegan avisos y después una
                persona revisa el caso. La falta de actividad, por sí sola, nunca entrega nada.
              </dd>
            </div>
          </dl>
        </>
      )}

      <h2>Qué está simulado</h2>
      <ul>
        <li>Los pagos y las renovaciones: no se cobra nada.</li>
        <li>
          {mode === "demo"
            ? "Los correos: no salen a internet; quedan en el buzón de desarrollo del servidor."
            : "Los correos: esta versión no envía ninguno. Las invitaciones se comparten con un código y la contraseña se recupera con tu código de recuperación."}
        </li>
        <li>La comprobación de un fallecimiento: la revisora aprueba con una evidencia ficticia, rotulada como simulación.</li>
      </ul>

      <h2>Si olvidas la contraseña, y qué no tiene arreglo</h2>
      <ul>
        <li>
          <strong>Con tu código de recuperación:</strong> en la pantalla de acceso, «He olvidado mi contraseña». Eliges una
          nueva y recibes otro código.
        </li>
        <li>
          <strong>Sin contraseña ni código:</strong> quien administra esta instalación (en tu equipo, tú mismo) puede poner
          una contraseña nueva desde la carpeta <code>backend</code> con <code>manage.py changepassword tu@correo</code>.
          Tus datos no se pierden: las claves que cifran los documentos están en el servidor, no salen de tu contraseña.
        </li>
        <li>
          <strong>Lo que no se puede recuperar:</strong> si se pierde el llavero del servidor (la carpeta{" "}
          <code>llavero</code>) y no hay copia, nadie puede volver a leer los documentos. Por eso conviene hacer copias con
          «Hacer copia de seguridad.cmd» y guardarlas fuera del equipo, como guardarías una contraseña.
        </li>
      </ul>

      <h2>Seguridad, sin exagerar</h2>
      <ul>
        <li>
          El cifrado es <strong>en el servidor</strong>: protege los archivos guardados, pero el servicio que tiene las
          claves puede descifrarlos para quien tenga permiso. No es cifrado de extremo a extremo.
        </li>
        <li>
          Para contraseñas, usa un gestor de contraseñas: por ejemplo, Bitwarden (en línea, con «acceso de emergencia»
          para alguien de confianza) o KeePassXC (gratuito, un archivo cifrado en tu equipo, sin servicio en línea). En
          un paquete puedes dejar una «nota de un solo uso» para explicar cómo acceder: se ve una vez y se borra.
        </li>
        <li>Lo que alguien descarga tras una entrega ya no se puede recuperar ni borrar desde aquí.</li>
      </ul>

      <h2>Usar la app con el teclado</h2>
      <ul>
        <li>
          <kbd>Tab</kbd> y <kbd>Mayús</kbd>+<kbd>Tab</kbd> recorren los controles; <kbd>Intro</kbd> activa el botón o envía
          el formulario.
        </li>
        <li>
          <kbd>Escape</kbd> cierra un formulario sin guardar. El primer control de cada pantalla es «Saltar al contenido».
        </li>
      </ul>

      <h2>Si algo no funciona</h2>
      <p>
        En Windows, la app arranca sola su servidor al abrirse (sin ventanas) y lo para al cerrarse; tarda unos segundos.
        Si arriba sigue apareciendo «Sin conexión», pulsa «Comprobar ahora» o arranca el servidor con «Iniciar Legado
        Digital.cmd». Si un mensaje no se entiende, anota lo que ponía y en qué pantalla estabas.
      </p>
    </section>
  );
}
