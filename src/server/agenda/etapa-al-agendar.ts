/**
 * A qué etapa pasa el lead cuando se agenda su cita. Pura.
 *
 * Si el pipeline tiene una etapa abierta marcada con el evento de Meta
 * «Schedule» (la de «cita agendada») y está más adelante, va ahí: el
 * pipeline puede tener en medio etapas que no son de cita, como «Sin
 * respuesta». Sin ella, la siguiente etapa abierta, como siempre. Nunca
 * retrocede ni sale de una etapa ganada o perdida.
 */
export type EtapaPipeline = { id: string; kind: string; capiEvent: string | null };

export function etapaAlAgendar(
  etapas: readonly EtapaPipeline[],
  actualId: string | null
): EtapaPipeline | null {
  const i = etapas.findIndex((e) => e.id === actualId);
  if (i < 0 || etapas[i]!.kind !== "open") return null;
  const adelante = etapas.slice(i + 1).filter((e) => e.kind === "open");
  return adelante.find((e) => e.capiEvent === "Schedule") ?? adelante[0] ?? null;
}
