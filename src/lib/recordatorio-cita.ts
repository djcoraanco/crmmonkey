import { dayLabelInTz, timeInTz } from "@/lib/time/slots";
import { horaLegible } from "@/lib/recordatorios";
import type { CustomValues } from "@/lib/custom-fields";

/**
 * 081 — Lo que una automatización (n8n + Evolution API) necesita para
 * recordar una cita por WhatsApp. Puro: tests/unit/recordatorio-cita.test.ts.
 */

/** Código de país para un número local de 10 dígitos, según la zona del negocio. */
const PREFIJO_POR_ZONA: Record<string, string> = {
  "America/Santo_Domingo": "1",
  "America/Puerto_Rico": "1",
  "America/New_York": "1",
  "America/Mexico_City": "52",
  "America/Bogota": "57",
};

/**
 * «809-555-0123» → «18095550123». `null` si no se puede saber el número
 * completo: es preferible no enviar que escribirle a un desconocido.
 */
export function normalizarWhatsapp(raw: unknown, timezone: string): string | null {
  const texto = String(raw ?? "").trim();
  // Letras o dos números juntos («809… / 829…»): no se adivina.
  if (!/^[+\d\s().-]+$/.test(texto)) return null;
  let d = texto.replace(/\D/g, "");
  const internacional = texto.startsWith("+") || d.startsWith("00");
  if (d.startsWith("00")) d = d.slice(2);
  if (!internacional && d.length === 10) {
    const prefijo = PREFIJO_POR_ZONA[timezone];
    return prefijo ? prefijo + d : null;
  }
  return d.length >= (internacional ? 8 : 11) && d.length <= 15 ? d : null;
}

const CLAVES_WHATSAPP = ["whatsapp", "telefono", "celular"];
const CLAVES_CORREO = ["correo_electronico", "correo", "email"];

function primero(valores: CustomValues, claves: string[]): string | null {
  for (const k of claves) {
    const v = valores[k];
    if (v !== null && v !== undefined && String(v).trim()) return String(v).trim();
  }
  return null;
}

export type RecordatorioDeCita = {
  bookingId: string;
  startUtc: string;
  nombre: string;
  /** Solo dígitos, con código de país; null si falta o no se entiende. */
  whatsapp: string | null;
  /** Lo que escribió el cliente, para corregirlo a mano. */
  whatsappOriginal: string | null;
  correo: string | null;
  /** «mañana jueves 17 de diciembre» */
  fecha: string;
  /** «9:15 a. m.» */
  hora: string;
};

export function armarRecordatorio(input: {
  bookingId: string;
  scheduledAt: Date;
  nombre: string;
  phone: string | null;
  valores: CustomValues;
  timezone: string;
  now: Date;
}): RecordatorioDeCita {
  const startUtc = input.scheduledAt.toISOString();
  // Primero el que dio para su cita; si no hay (o no sirve), el del chat.
  const dado = primero(input.valores, CLAVES_WHATSAPP);
  return {
    bookingId: input.bookingId,
    startUtc,
    nombre: input.nombre,
    whatsapp: normalizarWhatsapp(dado, input.timezone) ?? normalizarWhatsapp(input.phone, input.timezone),
    whatsappOriginal: dado ?? input.phone,
    correo: primero(input.valores, CLAVES_CORREO),
    fecha: dayLabelInTz(startUtc, input.timezone, input.now),
    hora: horaLegible(timeInTz(startUtc, input.timezone)),
  };
}
