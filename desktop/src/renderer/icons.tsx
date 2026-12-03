/**
 * Iconos de trazo propios (24×24, color del texto), dibujados aquí para no depender de nada externo.
 * Siempre acompañan a un texto visible: son decorativos (aria-hidden) y nunca sustituyen a la etiqueta.
 * Motivos del logo: diario con cierre, sobre, llave y corazón. Nada fúnebre ni infantil.
 */
const PATHS = {
  // apartados principales
  legado: "M6 3.5h10.5A1.5 1.5 0 0 1 18 5v14a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5ZM7.5 3.5v17M18 10h1.5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H18",
  personas: "M9 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 9 11ZM3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5M16 4.75a3 3 0 0 1 0 5.9M18 14.6c1.6.6 2.7 2.2 3 4.9",
  documentos: "M7 3.5h7l4.5 4.5v12.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5ZM14 3.5V8h4.5M9.5 15.5h5v3h-5zM10.5 15.5v-1a1.5 1.5 0 0 1 3 0v1",
  actividad: "M12 20s-7.5-4.4-7.5-10A4.25 4.25 0 0 1 12 7.3 4.25 4.25 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10ZM8.5 12.5h2l1-2 1.5 4 1-2h1.5",
  // opciones secundarias
  recibidos: "M4 13.5l2.5-8h11l2.5 8v5A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5v-5ZM4 13.5h4.5a3.5 3.5 0 0 0 7 0H20",
  invitaciones: "M3.5 9.5 12 4l8.5 5.5v9A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-9ZM3.5 9.5l8.5 5.5 8.5-5.5",
  orientacion: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM15.5 8.5l-2 5-5 2 2-5 5-2Z",
  avisos: "M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6l-7-2.5ZM12 8.5v4.5M12 16.2v.3",
  cuenta: "M12 12a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5ZM5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5",
  servicio: "M12 3.5v11M8 10.5l4 4 4-4M5 15.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-3.5",
  ayuda: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.5M12 16.5v.3",
  principal: "M5 4.5h14v15H5zM8.5 9h7M8.5 12.5h7M8.5 16h4",
  // acciones
  inventario: "M9.5 6.5h10M9.5 12h10M9.5 17.5h10M4.5 6.5l1 1 2-2M4.5 12l1 1 2-2M4.5 17.5l1 1 2-2",
  paquete: "M3.5 7A1.5 1.5 0 0 1 5 5.5h14A1.5 1.5 0 0 1 20.5 7v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17V7ZM3.5 7.5l8.5 6 8.5-6",
  bien: "M12 20s-7.5-4.4-7.5-10A4.25 4.25 0 0 1 12 7.3 4.25 4.25 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10ZM9 12.25l2 2 4-4",
  preparacion: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM15.5 15.5l5 5M7.75 10.5l2 2 3.5-3.5",
  subir: "M12 16V5M7.5 9.5 12 5l4.5 4.5M5 15.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-3.5",
  mas: "M12 5.5v13M5.5 12h13",
  seguir: "M5 12h13M13 6.5l5.5 5.5-5.5 5.5",
  llave: "M8.5 15.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12.5 11.5h8M17.5 11.5v3M20.5 11.5v2",
  candado: "M6.5 10.5h11A1.5 1.5 0 0 1 19 12v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5ZM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2",
  hecho: "M5 12.5l4.5 4.5L19 7.5",
  aviso: "M12 4 21 19.5H3L12 4ZM12 10v4.5M12 17v.3",
  menu: "M4.5 7h15M4.5 12h15M4.5 17h15",
  buscar: "M10.75 17.5a6.75 6.75 0 1 0 0-13.5 6.75 6.75 0 0 0 0 13.5ZM15.75 15.75l4.75 4.75",
  abajo: "M6.5 9.5l5.5 5.5 5.5-5.5",
  calendario: "M5.5 5.5h13A1.5 1.5 0 0 1 20 7v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5ZM4 10h16M8.5 3.5v4M15.5 3.5v4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`icon${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
