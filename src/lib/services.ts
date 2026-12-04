import { z } from "zod";
import { formatMoneyCents } from "@/lib/money";

/**
 * Catálogo de servicios y precios (lo puro).
 *
 * Lo usan tres mundos: la pantalla «Servicios y Precios» (etiquetas y
 * formato), la API (validación) y el perfil que lee el cerebro
 * (`/api/bot/profile` y `/api/bot/services`). Sin base de datos ni React, para
 * que las pruebas fijen cómo se presenta un precio y, sobre todo, que un
 * servicio sin precio JAMÁS viaje al agente con un monto inventado.
 */

export const PRICING_TYPES = ["fixed", "from", "quote_required"] as const;
export type PricingType = (typeof PRICING_TYPES)[number];

export const PRICING_LABELS: Record<PricingType, string> = {
  fixed: "Precio fijo",
  from: "Precio desde",
  quote_required: "Requiere cotización",
};

/** Categorías sugeridas (el dueño puede escribir cualquier otra). */
export const SUGGESTED_CATEGORIES = [
  "Letreros Neón LED",
  "Letreros en Acrílico",
  "Letras Corpóreas / 3D",
  "Cajas de Luz LED",
  "Impresión 3D",
  "Rotulación / Vinil",
  "Marketing Digital & Branding",
  "Otros Servicios",
] as const;

export const UNIT_SUGGESTIONS = [
  "por unidad",
  "por m²",
  "por metro lineal",
  "por letra",
  "por proyecto",
  "por mes",
] as const;

export type ServiceDto = {
  id: string;
  category: string;
  name: string;
  description: string | null;
  specifications: string | null;
  pricingType: PricingType;
  priceCents: number | null;
  currency: string;
  unitLabel: string | null;
  deliveryTime: string | null;
  isActive: boolean;
  position: number;
};

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

/** Alta/edición de un servicio. `priceCents` en centavos enteros. */
export const serviceInputSchema = z
  .object({
    category: z.string().trim().min(1, "La categoría es obligatoria").max(80),
    name: z.string().trim().min(1, "El nombre es obligatorio").max(120),
    description: texto(2000),
    specifications: texto(2000),
    pricingType: z.enum(PRICING_TYPES),
    priceCents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    currency: z.string().trim().regex(/^[A-Z]{3}$/, "Moneda ISO de 3 letras").default("MXN"),
    unitLabel: texto(60),
    deliveryTime: texto(80),
    isActive: z.boolean().default(true),
  })
  .transform((v) => ({
    ...v,
    // Un servicio «a cotizar» no guarda monto: así nunca se filtra uno viejo.
    priceCents: v.pricingType === "quote_required" ? null : (v.priceCents ?? null),
  }));

export type ServiceInput = z.output<typeof serviceInputSchema>;

/** Edición parcial: mismos campos, todos opcionales. */
export const servicePatchSchema = z.object({
  category: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  description: texto(2000),
  specifications: texto(2000),
  pricingType: z.enum(PRICING_TYPES).optional(),
  priceCents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  unitLabel: texto(60),
  deliveryTime: texto(80),
  isActive: z.boolean().optional(),
  position: z.number().int().min(0).max(100_000).optional(),
});

export const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(1000),
});

/**
 * ¿El agente puede decir un precio? Solo con precio fijo o «desde» y un monto
 * capturado. Todo lo demás se cotiza a medida.
 */
export function tienePrecio(
  s: Pick<ServiceDto, "pricingType" | "priceCents">
): boolean {
  return s.pricingType !== "quote_required" && s.priceCents !== null && s.priceCents >= 0;
}

/** El precio como lo lee una persona: «$1,500.00 MXN por m²», «Desde $900.00…». */
export function formatServicePrice(
  s: Pick<ServiceDto, "pricingType" | "priceCents" | "currency" | "unitLabel">
): string {
  if (!tienePrecio(s)) return "Requiere cotización personalizada";
  const monto = formatMoneyCents(s.priceCents, s.currency) ?? "";
  const unidad = s.unitLabel ? ` ${s.unitLabel}` : "";
  const base = `${monto} ${s.currency}${unidad}`;
  return s.pricingType === "from" ? `Desde ${base}` : base;
}

/** Ordena por posición y, a igualdad, por nombre. */
export function ordenarServicios<T extends Pick<ServiceDto, "position" | "name">>(list: T[]): T[] {
  return [...list].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "es"));
}

/** Agrupa por categoría conservando el orden de aparición. */
export function agruparPorCategoria<T extends Pick<ServiceDto, "category">>(
  list: T[]
): { category: string; items: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const s of list) {
    const g = grupos.get(s.category) ?? [];
    g.push(s);
    grupos.set(s.category, g);
  }
  return [...grupos.entries()].map(([category, items]) => ({ category, items }));
}

/** Lo que viaja estructurado al cerebro (`services` del perfil y `/api/bot/services`). */
export type BotService = {
  id: string;
  category: string;
  name: string;
  description: string | null;
  specifications: string | null;
  pricingType: PricingType;
  /** null si se cotiza a medida: el agente NO debe estimar nada. */
  priceCents: number | null;
  currency: string;
  unitLabel: string | null;
  deliveryTime: string | null;
  /** El precio ya redactado («Desde $900.00 MXN por letra») o «Requiere cotización…». */
  priceText: string;
  quoteRequired: boolean;
};

export function serializeServiceForBot(s: ServiceDto): BotService {
  const conPrecio = tienePrecio(s);
  return {
    id: s.id,
    category: s.category,
    name: s.name,
    description: s.description,
    specifications: s.specifications,
    pricingType: conPrecio ? s.pricingType : "quote_required",
    priceCents: conPrecio ? s.priceCents : null,
    currency: s.currency,
    unitLabel: s.unitLabel,
    deliveryTime: s.deliveryTime,
    priceText: formatServicePrice(s),
    quoteRequired: !conPrecio,
  };
}

/** Solo los activos, en orden, listos para el cerebro. */
export function serviciosParaBot(list: ServiceDto[]): BotService[] {
  return ordenarServicios(list.filter((s) => s.isActive)).map(serializeServiceForBot);
}

/** Encabezado del bloque del catálogo dentro del conocimiento. */
export const CATALOGO_MARCADOR = "CATÁLOGO DE SERVICIOS Y PRECIOS";

/**
 * El catálogo en texto, para el `kb` que lee el agente. Claro y sin
 * ambigüedad: cada servicio dice si su precio es fijo, «desde» o a cotizar.
 */
export function renderServiciosKb(list: BotService[]): string {
  if (list.length === 0) return "";
  const bloques = agruparPorCategoria(list).map(({ category, items }) => {
    const lineas = items.map((s) => {
      const partes = [`• ${s.name} — ${s.priceText}`];
      if (s.description) partes.push(`  Descripción: ${s.description}`);
      if (s.specifications) partes.push(`  Materiales / datos para cotizar: ${s.specifications}`);
      if (s.deliveryTime) partes.push(`  Tiempo de entrega: ${s.deliveryTime}`);
      return partes.join("\n");
    });
    return `## ${category}\n${lineas.join("\n")}`;
  });
  return `${CATALOGO_MARCADOR}\n\n${bloques.join("\n\n")}`;
}

/** Marcador de las reglas añadidas a `profile.instructions`. */
export const REGLAS_MARCADOR = "REGLAS DEL CATÁLOGO DE SERVICIOS (obligatorias)";

/**
 * Reglas que el agente DEBE seguir con el catálogo. Van en `instructions`
 * porque es lo que todo cerebro lee como comportamiento.
 */
export function reglasDelCatalogo(opts: { agenda: boolean }): string {
  const cita = opts.agenda
    ? "agendar una cita telefónica (llamada de asesoría) con la agenda del CRM: ofrece los horarios disponibles y reserva el que elija"
    : "agendar una llamada telefónica de asesoría: pide el mejor horario para llamarle y pasa la conversación a una persona para que la confirme";
  return [
    REGLAS_MARCADOR,
    "1. Cuando el cliente pregunte por un servicio (letreros neón, acrílico, letras corpóreas, cajas de luz LED, impresión 3D, rotulación, marketing), explícale con claridad el servicio, sus materiales y el tiempo de entrega según el catálogo, y haz preguntas breves y útiles para cotizar (medidas aproximadas ancho x alto, interior o exterior, si ya tiene diseño o logo en vector, ubicación para instalación, foto del espacio).",
    "2. Si el servicio tiene precio configurado (precio fijo o «desde»), informa exactamente ese costo o el rango «desde…» tal como aparece en el catálogo, con su unidad.",
    "3. Si el servicio dice «Requiere cotización personalizada» (o no tiene monto), NUNCA inventes, estimes ni redondees un precio. Explica amablemente que ese trabajo se cotiza a medida y ofrece las dos opciones:",
    "   a) Hablar con un asesor humano: activa el traspaso (handoff) con el motivo «cotización personalizada» para que un asesor lo atienda en la Bandeja.",
    `   b) ${cita.charAt(0).toUpperCase()}${cita.slice(1)}.`,
    "4. No ofrezcas servicios que no estén en el catálogo; si piden algo distinto, ofrece canalizarlo con un asesor.",
  ].join("\n");
}

/* ============================================================
 * Catálogo de ejemplo (semilla editable: rótulos, impresión y marketing)
 * ============================================================ */

export type ServicioSemilla = Omit<ServiceInput, "currency" | "isActive"> & {
  currency?: string;
};

/**
 * Lo que carga el botón «Cargar catálogo de ejemplo». Es un punto de
 * partida: todo se puede editar o borrar y la semilla es idempotente (no
 * duplica un servicio que ya exista con la misma categoría y nombre).
 * Sin montos inventados: los precios se dejan «a cotizar» salvo ejemplos
 * claramente marcados como «desde» que el dueño debe ajustar.
 */
export const CATALOGO_EJEMPLO: ServicioSemilla[] = [
  {
    category: "Letreros Neón LED",
    name: "Letrero neón LED personalizado",
    description:
      "Letrero de neón flexible LED con tu logo, frase o nombre. Ideal para negocios, eventos, bodas y decoración. Bajo consumo y larga duración.",
    specifications:
      "Neón flex LED sobre acrílico transparente o negro, eliminador incluido, opción dimmer y control. Pedir: texto o logo, medida aproximada (ancho x alto), color(es), interior o exterior, y si lleva instalación.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por pieza",
    deliveryTime: "5-7 días hábiles",
  },
  {
    category: "Letreros Neón LED",
    name: "Neón LED para eventos (renta o venta)",
    description: "Frases neón listas para bodas, XV años, fiestas y activaciones de marca.",
    specifications: "Pedir: fecha del evento, frase, medida y si es renta o compra.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por pieza",
    deliveryTime: "3-5 días hábiles",
  },
  {
    category: "Letreros en Acrílico",
    name: "Letrero en acrílico corte láser",
    description:
      "Letreros, placas y logotipos en acrílico cortado y grabado con láser, con acabados brillantes, espejo o mate.",
    specifications:
      "Acrílico de 3 a 10 mm, colores sólidos, espejo o transparente; separadores de acero. Pedir: logo en vector (AI, PDF, SVG), medidas y lugar de instalación.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por pieza",
    deliveryTime: "3-5 días hábiles",
  },
  {
    category: "Letras Corpóreas / 3D",
    name: "Letras corpóreas 3D",
    description: "Letras volumétricas para fachada o recepción en PVC, acrílico o acero, con o sin iluminación.",
    specifications:
      "PVC espumado, acrílico o lámina; opcional iluminación LED frontal o retroiluminada. Pedir: texto o logo en vector, altura de letra, material, interior/exterior y foto de la fachada.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por letra",
    deliveryTime: "7-10 días hábiles",
  },
  {
    category: "Cajas de Luz LED",
    name: "Caja de luz LED (lightbox)",
    description: "Anuncio luminoso de una o dos caras para fachada o interior, con iluminación LED de bajo consumo.",
    specifications:
      "Estructura de aluminio, cara de acrílico o lona translúcida, módulos LED. Pedir: medidas, una o dos caras, diseño y ubicación (altura de instalación).",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por m²",
    deliveryTime: "7-12 días hábiles",
  },
  {
    category: "Impresión 3D",
    name: "Impresión 3D por pieza",
    description: "Prototipos, maquetas, figuras, refacciones y piezas promocionales impresas en 3D.",
    specifications:
      "PLA, PETG o resina. Pedir: archivo STL/OBJ (o foto/idea para modelarlo), medidas, color y cantidad.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por pieza",
    deliveryTime: "2-5 días hábiles",
  },
  {
    category: "Rotulación / Vinil",
    name: "Rotulación en vinil (vehículos, cristales y muros)",
    description: "Rotulación de vehículos, vitrinas, muros y señalética con vinil de corte o impreso.",
    specifications:
      "Vinil de corte, impreso, microperforado o esmerilado. Pedir: superficie a rotular, medidas o modelo del vehículo, diseño y si requiere instalación.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por m²",
    deliveryTime: "2-4 días hábiles",
  },
  {
    category: "Marketing Digital & Branding",
    name: "Diseño de logotipo e identidad de marca",
    description: "Creación o rediseño de logotipo, paleta de colores, tipografías y manual básico de marca.",
    specifications: "Pedir: nombre del negocio, giro, referencias que le gusten y si ya tiene un logo previo.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por proyecto",
    deliveryTime: "5-10 días hábiles",
  },
  {
    category: "Marketing Digital & Branding",
    name: "Gestión de redes sociales y campañas",
    description: "Contenido, diseño de publicaciones y campañas de anuncios en Meta (Facebook e Instagram).",
    specifications: "Pedir: redes que maneja, objetivo (ventas, mensajes, seguidores) y presupuesto mensual para anuncios.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por mes",
    deliveryTime: "Arranque en 3-5 días hábiles",
  },
  {
    category: "Otros Servicios",
    name: "Diseño gráfico y servicios personalizados",
    description: "Diseño de piezas a la medida, instalación de letreros, mantenimiento y proyectos especiales.",
    specifications: "Pedir: descripción del proyecto, medidas, fotos de referencia y ubicación.",
    pricingType: "quote_required",
    priceCents: null,
    unitLabel: "por proyecto",
    deliveryTime: "Según el proyecto",
  },
];

/** Llave de idempotencia de la semilla: categoría + nombre, sin mayúsculas. */
export function llaveServicio(s: { category: string; name: string }): string {
  return `${s.category.trim().toLowerCase()}::${s.name.trim().toLowerCase()}`;
}

/** Los servicios de la semilla que aún no existen (re-ejecutable). */
export function semillasFaltantes(
  existentes: { category: string; name: string }[],
  semilla: ServicioSemilla[] = CATALOGO_EJEMPLO
): ServicioSemilla[] {
  const ya = new Set(existentes.map(llaveServicio));
  return semilla.filter((s) => !ya.has(llaveServicio(s)));
}
