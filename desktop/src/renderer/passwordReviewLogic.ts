/**
 * Lógica de «Revisar una contraseña» sin React, para poder probarla (tests/unit/passwordCheck.test.ts).
 * La interfaz no calcula nada: pide la revisión al proceso principal por el puente.
 */
import type { LegadoBridge, PasswordCheck } from "../shared/types";

const LOCAL_SOURCE = "Lista local de contraseñas comunes incluida en la app";
const PWNED_SOURCE = "Pwned Passwords (Have I Been Pwned), consulta por rango";

/**
 * Primero la lista local; la consulta externa solo si se ha pedido. Si el puente falla, el resultado es
 * «no se ha podido comprobar» en vez de dejar la pantalla esperando.
 */
export async function runReview(
  bridge: Pick<LegadoBridge, "checkPasswordLocal" | "checkPasswordBreaches">,
  password: string,
  online: boolean,
  now: () => Date = () => new Date(),
): Promise<PasswordCheck[]> {
  const failed = (source: string): PasswordCheck => ({ kind: "unavailable", checkedAt: now().toISOString(), source });
  let local: PasswordCheck;
  try {
    local = await bridge.checkPasswordLocal(password);
  } catch {
    local = failed(LOCAL_SOURCE);
  }
  if (!online || local.kind === "invalid") return [local];
  try {
    return [local, await bridge.checkPasswordBreaches(password)];
  } catch {
    return [local, failed(PWNED_SOURCE)];
  }
}

/** Solo vale la última revisión: si la contraseña cambia o se pide otra mientras tanto, la anterior se descarta. */
export function latestOnly() {
  let current = 0;
  return {
    /** Empieza una revisión; devuelve una función que dice si sigue siendo la última. */
    start(): () => boolean {
      const mine = ++current;
      return () => mine === current;
    },
    cancel(): void {
      current++;
    },
  };
}
