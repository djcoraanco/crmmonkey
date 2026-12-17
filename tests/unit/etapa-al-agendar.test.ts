import { describe, expect, it } from "vitest";
import { etapaAlAgendar, type EtapaPipeline } from "@/server/agenda/etapa-al-agendar";

/** El pipeline de Estudio Demo: «Sin respuesta» va antes de la etapa de cita. */
const etapas: EtapaPipeline[] = [
  { id: "nuevo", kind: "open", capiEvent: "Lead" },
  { id: "conversacion", kind: "open", capiEvent: "Contact" },
  { id: "sin_respuesta", kind: "open", capiEvent: null },
  { id: "agendada", kind: "open", capiEvent: "Schedule" },
  { id: "asistio", kind: "open", capiEvent: null },
  { id: "cliente", kind: "won", capiEvent: "Purchase" },
  { id: "perdido", kind: "lost", capiEvent: null },
];

describe("etapaAlAgendar", () => {
  it("salta a la etapa de cita agendada, no a la siguiente («Sin respuesta»)", () => {
    expect(etapaAlAgendar(etapas, "conversacion")?.id).toBe("agendada");
    expect(etapaAlAgendar(etapas, "nuevo")?.id).toBe("agendada");
  });

  it("ya pasada la etapa de cita, avanza a la siguiente abierta", () => {
    expect(etapaAlAgendar(etapas, "agendada")?.id).toBe("asistio");
    expect(etapaAlAgendar(etapas, "asistio")).toBeNull();
  });

  it("sin etapa de cita, la siguiente abierta (comportamiento de siempre)", () => {
    const sin = etapas.map((e) => ({ ...e, capiEvent: null }));
    expect(etapaAlAgendar(sin, "conversacion")?.id).toBe("sin_respuesta");
  });

  it("nunca mueve a un lead ganado, perdido o sin etapa", () => {
    expect(etapaAlAgendar(etapas, "cliente")).toBeNull();
    expect(etapaAlAgendar(etapas, "perdido")).toBeNull();
    expect(etapaAlAgendar(etapas, null)).toBeNull();
  });
});
