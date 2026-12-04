import type { ContactDto } from "@/lib/types";
import { formatearValor, ordenarCampos, type CustomFieldDto } from "@/lib/custom-fields";
import { CHANNEL_LABELS, type ChannelValue } from "@/lib/contact-extras";
import { formatMoneyCents } from "@/lib/money";

/**
 * Exportar la lista de Contactos YA FILTRADA (búsqueda, canal, etapa,
 * archivados) a Excel y PDF.
 *
 * La tabla (encabezados y filas en texto) es pura y se prueba sola; armar el
 * libro de Excel (`xlsx`) y el PDF (`jspdf` + `jspdf-autotable`) carga esas
 * librerías bajo demanda, solo al pulsar el botón: no pesan en la pantalla.
 */

const SOURCE_TEXT: Record<string, string> = {
  anuncio: "Anuncio",
  organico: "Orgánico",
  referido: "Referido",
  conocido: "Conocido",
  otro: "Otro",
};

export const COLUMNAS_BASE = [
  "Nombre",
  "Teléfono / Identidad",
  "Canal",
  "Etapa",
  "Etiquetas",
  "Origen",
  "Valor",
  "Último mensaje",
] as const;

export type TablaExport = { encabezados: string[]; filas: string[][] };

function fechaHora(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  }).format(d);
}

/** La tabla en texto: columnas base + un campo personalizado por columna. Pura. */
export function tablaDeContactos(
  contacts: ContactDto[],
  campos: CustomFieldDto[],
  opts: { currency?: string; timeZone?: string } = {}
): TablaExport {
  const ordenados = ordenarCampos(campos);
  const encabezados = [...COLUMNAS_BASE, ...ordenados.map((f) => f.label)];
  const filas = contacts.map((c) => {
    const moneda = c.currency ?? opts.currency ?? "MXN";
    const origen = c.source ? (SOURCE_TEXT[c.source.value] ?? c.source.value) : "";
    return [
      c.name,
      c.phone ?? "",
      c.channel ? CHANNEL_LABELS[c.channel as ChannelValue] ?? c.channel : "WhatsApp",
      c.stageName ?? "",
      (c.tags ?? []).join(", "),
      origen,
      c.amountCents != null ? (formatMoneyCents(c.amountCents, moneda) ?? "") : "",
      fechaHora(c.lastMessageAt, opts.timeZone),
      ...ordenados.map((f) => formatearValor(f, c.customFields?.[f.key], opts.currency ?? "MXN")),
    ];
  });
  return { encabezados, filas };
}

/** `mi-crm-contactos-2026-12-04.xlsx` a partir del nombre de la marca. Pura. */
export function nombreArchivo(marca: string, extension: "xlsx" | "pdf", fecha = new Date()): string {
  const base =
    marca
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "crm";
  return `${base}-contactos-${fecha.toISOString().slice(0, 10)}.${extension}`;
}

/** El libro de Excel como bytes (una hoja «Contactos»). */
export async function libroExcel(tabla: TablaExport, marca: string): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  const hoja = XLSX.utils.aoa_to_sheet([tabla.encabezados, ...tabla.filas]);
  // Ancho de columna aproximado al contenido (tope 50).
  hoja["!cols"] = tabla.encabezados.map((h, i) => ({
    wch: Math.min(50, Math.max(h.length, ...tabla.filas.map((f) => (f[i] ?? "").length)) + 2),
  }));
  const libro = XLSX.utils.book_new();
  libro.Props = { Title: `${marca} — Contactos`, Author: marca };
  XLSX.utils.book_append_sheet(libro, hoja, "Contactos");
  const out = XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(out);
}

/** El PDF como bytes: horizontal, con título de la marca y la tabla. */
export async function documentoPdf(tabla: TablaExport, marca: string, fecha = new Date()): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setProperties({ title: `${marca} — Contactos`, author: marca, creator: marca });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(`${marca} — Contactos`, 40, 40);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `${tabla.filas.length} contacto(s) · Exportado el ${fecha.toLocaleDateString("es-MX")}`,
    40,
    56
  );
  autoTable(doc, {
    head: [tabla.encabezados],
    body: tabla.filas,
    startY: 68,
    styles: { fontSize: 7.5, cellPadding: 3, overflow: "linebreak", textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [243, 246, 244] },
    margin: { left: 40, right: 40 },
  });
  return new Uint8Array(doc.output("arraybuffer"));
}

/** Dispara la descarga en el navegador. */
export function descargar(bytes: Uint8Array, nombre: string, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const MIME_PDF = "application/pdf";
