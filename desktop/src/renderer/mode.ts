import { createContext, useContext } from "react";

/** Modo del servidor: «demo» (datos ficticios, buzón de desarrollo) o «real» (cuentas de verdad, sin correo). */
export type AppMode = "demo" | "real";
export const ModeContext = createContext<AppMode>("demo");
export const useMode = () => useContext(ModeContext);
