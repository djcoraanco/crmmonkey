import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";

/**
 * 080 — Horario de los recordatorios del agente.
 *
 * El cerebro (Nea) manda un empujón de seguimiento horas después de que el
 * cliente se calla, a la hora que caiga: a las 3 a. m. si toca. El CRM no
 * puede cambiar cuándo lo piensa el cerebro, pero todo mensaje sale por aquí,
 * así que lo RETIENE y lo envía a la siguiente hora permitida del negocio
 * (p. ej. 08:00, 14:00 y 18:00).
 *
 * Cada hora abre una ventana de `VENTANA_MIN`: un recordatorio que llega a
 * las 14:20 con «14:00» en la lista sale en el acto; uno de las 15:30 espera
 * a las 18:00.
 *
 * Una respuesta a lo que el cliente acaba de escribir NO es un recordatorio:
 * esas salen siempre al momento. Se distingue por el tiempo: si el cliente
 * escribió hace menos de `UMBRAL_SEGUIMIENTO_MIN`, es una respuesta.
 *
 * Puro: sin base ni reloj (tests/unit/recordatorios.test.ts).
 */

export const VENTANA_MIN = 60;
export const UMBRAL_SEGUIMIENTO_MIN = 60;
export const MAX_HORAS = 12;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function esHora(v: string): boolean {
  return HHMM.test(v);
}

/** Ordenadas y sin repetir. Vacía o ausente ⇒ null (sin horario: salen al momento). */
export function normalizarHoras(horas: readonly string[] | null | undefined): string[] | null {
  if (!horas || horas.length === 0) return null;
  const limpias = [...new Set(horas.filter(esHora))].sort();
  return limpias.length ? limpias.slice(0, MAX_HORAS) : null;
}

/**
 * Lee lo que escribe el dueño: «8, 14:00, 6 pm». Separadas por coma o punto y
 * coma; acepta 24 h o a. m./p. m. Vacío ⇒ `[]` (sin horario).
 */
export function leerHoras(texto: string): { ok: true; horas: string[] } | { ok: false; error: string } {
  const partes = texto
    .split(/[,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const horas: string[] = [];
  for (const p of partes) {
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/i.exec(p);
    if (!m) return { ok: false, error: `«${p}» no es una hora (usa 8:00, 14:30 o 6 pm)` };
    let h = Number(m[1]);
    const min = Number(m[2] ?? "0");
    const sufijo = m[3]?.toLowerCase().replace(/[.\s]/g, "");
    if (sufijo) {
      if (h < 1 || h > 12) return { ok: false, error: `«${p}» no es una hora válida` };
      if (sufijo === "pm" && h !== 12) h += 12;
      if (sufijo === "am" && h === 12) h = 0;
    }
    const hhmm = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    if (!esHora(hhmm)) return { ok: false, error: `«${p}» no es una hora válida` };
    horas.push(hhmm);
  }
  if (new Set(horas).size > MAX_HORAS) {
    return { ok: false, error: `Como mucho ${MAX_HORAS} horas` };
  }
  return { ok: true, horas: normalizarHoras(horas) ?? [] };
}

/** «08:00, 14:00, 18:00» → «8:00 a. m., 2:00 p. m. y 6:00 p. m.» para mostrar. */
export function horaLegible(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}

/** ¿Es un recordatorio (el cliente no escribió hace poco) y no una respuesta? */
export function esSeguimiento(ultimoEntrante: Date | null, now: Date): boolean {
  if (!ultimoEntrante) return true;
  return now.getTime() - ultimoEntrante.getTime() >= UMBRAL_SEGUIMIENTO_MIN * 60_000;
}

/**
 * Cuándo puede salir un recordatorio: `null` = ahora mismo (sin horario, o
 * dentro de la ventana de una de las horas); si no, el instante de la
 * siguiente hora permitida en la zona del negocio.
 */
export function siguienteSalida(
  now: Date,
  horas: readonly string[] | null | undefined,
  timezone: string
): Date | null {
  const lista = normalizarHoras(horas);
  if (!lista) return null;
  const hoy = dayIsoInTz(now, timezone);
  // Desde ayer: la ventana de una hora de las 23:30 sigue abierta a las 0:10.
  for (let d = -1; d <= 2; d++) {
    const dia = addDaysISO(hoy, d);
    for (const h of lista) {
      const inicio = zonedWallClockToUtc(dia, h, timezone);
      if (!inicio) continue;
      const fin = inicio.getTime() + VENTANA_MIN * 60_000;
      if (inicio.getTime() <= now.getTime() && now.getTime() < fin) return null;
      if (inicio.getTime() > now.getTime()) return inicio;
    }
  }
  return null;
}

export type MotivoDescarte = "cliente_escribio" | "ia_pausada" | "agente_apagado" | "prueba";

/**
 * Al llegar la hora: ¿sigue teniendo sentido el recordatorio? Si el cliente
 * escribió después de retenerlo, el cerebro ya le contestó a eso y el
 * recordatorio sobraría. Si un humano tomó la conversación o se apagó el
 * agente, la IA no habla. `null` = enviar.
 */
export function motivoParaNoEnviar(input: {
  retenidoEn: Date;
  ultimoEntrante: Date | null;
  aiEnabled: boolean;
  handoffAt: Date | null;
  agenteEncendido: boolean;
  isTest: boolean;
}): MotivoDescarte | null {
  if (input.isTest) return "prueba";
  if (!input.agenteEncendido) return "agente_apagado";
  if (!input.aiEnabled || input.handoffAt) return "ia_pausada";
  if (input.ultimoEntrante && input.ultimoEntrante.getTime() > input.retenidoEn.getTime()) {
    return "cliente_escribio";
  }
  return null;
}
