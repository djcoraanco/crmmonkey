import { z } from "zod";

/** Piezas compartidas de los contactos (canal y etiquetas). */

export const CHANNEL_VALUES = ["whatsapp", "instagram", "messenger", "tiktok"] as const;
export type ChannelValue = (typeof CHANNEL_VALUES)[number];

export const CHANNEL_LABELS: Record<ChannelValue, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  messenger: "Messenger",
  tiktok: "TikTok",
};

/** Insignia corta de canal (tarjetas del Pipeline, Bandeja). */
export const CHANNEL_SHORT: Record<ChannelValue, string> = {
  whatsapp: "WA",
  instagram: "IG",
  messenger: "FB",
  tiktok: "TT",
};

/** Etiquetas: textos cortos, sin repetidos, máximo 20. */
export const tagsSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .transform((tags) => normalizarEtiquetas(tags));

export function normalizarEtiquetas(tags: string[]): string[] {
  const vistas = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    const limpia = t.trim().replace(/\s+/g, " ");
    const llave = limpia.toLowerCase();
    if (!limpia || vistas.has(llave)) continue;
    vistas.add(llave);
    out.push(limpia);
  }
  return out.slice(0, 20);
}

/** «neón, Monterrey , VIP» → ["neón", "Monterrey", "VIP"]. */
export function etiquetasDeTexto(texto: string): string[] {
  return normalizarEtiquetas(texto.split(","));
}
