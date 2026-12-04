import {
  CalendarDays,
  ChartColumn,
  FlaskConical,
  Inbox,
  Kanban,
  ListChecks,
  Settings,
  Sparkles,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import { canConfigure } from "@/lib/auth/roles";

/**
 * #87 — El modelo del menú, separado del componente que lo pinta.
 *
 * Qué entradas existen lo deciden dos cosas que el nav de cliente no puede
 * leer solo: las banderas de la instancia (`AGENDA`, `CHANNELS`, `ATRIBUCION`,
 * que bajan por prop desde el servidor) y el rol de quien mira. Tenerlo aquí,
 * sin React, deja que una prueba unitaria afirme qué aparece y qué no sin
 * dibujar nada.
 */

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Muestra el contador de no leídos (solo la Bandeja). */
  badge?: boolean;
};

export type NavGroup = {
  /** Encabezado pequeño; sin él, el grupo es una entrada suelta. */
  title?: string;
  items: NavItem[];
};

/** La única entrada que va abajo, separada del resto. */
export const SETTINGS_ITEM: NavItem = {
  href: "/settings",
  label: "Ajustes",
  icon: Settings,
};

/** Título de la sección de Ajustes en la barra lateral. */
export const SETTINGS_GROUP_TITLE = "Configuración";

/**
 * Grupos de la barra lateral: lo que se trabaja cada día
 * («CRM & Trabajo»), lo que vende el negocio y configura al agente
 * («Negocio & IA») y, aparte, «Configuración» con Ajustes (`SETTINGS_ITEM`).
 */
export function appNavGroups({
  agenda = false,
  role,
}: {
  /** 015 — «Citas y Llamadas» solo existe si esta instancia encendió la agenda. */
  agenda?: boolean;
  /** #86 — La guía de inicio solo para quien puede configurar. */
  role?: string | null;
}): NavGroup[] {
  const trabajo: NavItem[] = [
    { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true },
    { href: "/pipeline", label: "Pipeline", icon: Kanban },
    { href: "/contacts", label: "Contactos", icon: Users },
  ];
  if (agenda) trabajo.push({ href: "/bookings", label: "Citas y Llamadas", icon: CalendarDays });
  // 019 — Se mide al final del trabajo del día.
  trabajo.push({ href: "/results", label: "Resultados", icon: ChartColumn });

  const negocio: NavItem[] = [
    { href: "/services", label: "Servicios y Precios", icon: Tags },
    { href: "/agent", label: "Agente", icon: Sparkles },
    { href: "/lab", label: "Laboratorio", icon: FlaskConical },
  ];
  // Un miembro del equipo no puede hacer ninguno de los pasos de la guía.
  if (canConfigure(role)) {
    negocio.push({ href: "/onboarding", label: "Guía de inicio", icon: ListChecks });
  }

  return [
    { title: "CRM & Trabajo", items: trabajo },
    { title: "Negocio & IA", items: negocio },
  ];
}

/**
 * El título de la barra superior según la ruta. Ajustes gana en todo
 * `/settings/*`; una ruta desconocida cae al nombre del negocio (white-label).
 */
const TITULOS: { href: string; titulo: string }[] = [
  { href: "/inbox", titulo: "Bandeja" },
  { href: "/pipeline", titulo: "Pipeline" },
  { href: "/contacts", titulo: "Contactos" },
  { href: "/bookings", titulo: "Citas y Llamadas" },
  { href: "/calendar", titulo: "Citas y Llamadas" },
  { href: "/results", titulo: "Resultados" },
  { href: "/services", titulo: "Servicios y Precios" },
  { href: "/agent", titulo: "Agente" },
  { href: "/lab", titulo: "Laboratorio" },
  { href: "/onboarding", titulo: "Guía de inicio" },
  { href: "/settings", titulo: "Ajustes" },
];

export function tituloDeRuta(pathname: string, respaldo = "CRM"): string {
  return TITULOS.find((t) => isNavActive(pathname, t.href))?.titulo ?? respaldo;
}

/** «jueves, 4 de diciembre de 2026», en español y en la zona dada. */
export function fechaEnEspanol(fecha: Date = new Date(), timeZone?: string): string {
  const texto = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  }).format(fecha);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export type SettingsLink = { href: string; label: string };

export type SettingsSection = {
  title: string;
  links: SettingsLink[];
};

/**
 * Ajustes en tres secciones: por dónde entran los mensajes, qué hace el agente
 * con ellos y lo que es del negocio. Una pestaña por canal no escala; una
 * sección por canal, sí: cada canal nuevo cae en "Canales" sin tocar el resto.
 *
 * Instagram no tiene pantalla propia todavía: sus credenciales se guardan
 * por API (`/api/settings/instagram`). Cuando la tenga, va aquí tras
 * `CHANNELS`, igual que Messenger.
 */
export function settingsSections({
  agenda = false,
  atribucion = false,
  instagram = false,
  messenger = false,
  tiktok = false,
  api = false,
}: {
  agenda?: boolean;
  /** 016 — "Anuncios" existe solo con la bandera ATRIBUCION. */
  atribucion?: boolean;
  /** 023 — "Instagram" solo si el canal está encendido con CHANNELS. */
  instagram?: boolean;
  /** 017 — "Messenger", igual. */
  messenger?: boolean;
  /** 022 — "TikTok", igual: solo con el canal en CHANNELS. */
  tiktok?: boolean;
  /** 069 — "API" solo con `API_V1=on` y para quien configura. */
  api?: boolean;
}): SettingsSection[] {
  const canales: SettingsLink[] = [];
  // 023 — "Estado" reúne todos los canales; con WhatsApp solo no aporta nada
  // que su pantalla no diga, así que no existe (ADR-001).
  if (instagram || messenger || tiktok) {
    canales.push({ href: "/settings/channels", label: "Estado" });
  }
  canales.push({ href: "/settings/whatsapp", label: "WhatsApp" });
  if (instagram) canales.push({ href: "/settings/instagram", label: "Instagram" });
  if (messenger) canales.push({ href: "/settings/messenger", label: "Messenger" });
  if (tiktok) canales.push({ href: "/settings/tiktok", label: "TikTok" });

  // #85 — el proveedor de IA se configura aquí; el entorno queda de respaldo.
  const agente: SettingsLink[] = [{ href: "/settings/ai", label: "IA" }];
  if (agenda) agente.push({ href: "/settings/calendar", label: "Agenda" });

  const negocio: SettingsLink[] = [
    { href: "/settings/branding", label: "Marca" },
    // 062 — Tema, letra, tamaño y densidad (cada quien la suya).
    { href: "/settings/appearance", label: "Apariencia" },
    { href: "/settings/templates", label: "Plantillas" },
    // 049 — lo que el equipo inserta con «/atajo» en la Bandeja.
    { href: "/settings/quick-replies", label: "Respuestas rápidas" },
    { href: "/settings/team", label: "Equipo" },
    // copia de seguridad comprimida de la organización.
    { href: "/settings/backups", label: "Respaldos" },
  ];
  if (atribucion) negocio.push({ href: "/settings/ads", label: "Anuncios" });
  // 069 — llaves de la API, el MCP y las apps conectadas (claude.ai, ChatGPT…).
  if (api) negocio.push({ href: "/settings/api", label: "API y MCP" });

  return [
    { title: "Canales", links: canales },
    { title: "Agente", links: agente },
    { title: "Negocio", links: negocio },
  ];
}

/** Activa si la ruta es la entrada o cuelga de ella (`/inbox/cv_123`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
