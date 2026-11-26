import type { LegadoBridge } from "../shared/types";

declare global {
  interface Window {
    legado?: LegadoBridge;
  }
}

declare module "virtual:brand.css";
