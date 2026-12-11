import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  esSeguimiento,
  horaLegible,
  leerHoras,
  motivoParaNoEnviar,
  normalizarHoras,
  siguienteSalida,
} from "@/lib/recordatorios";

/**
 * 080 — Los recordatorios del agente no salen de madrugada: esperan a la
 * siguiente hora permitida (8:00, 14:00, 18:00 en Plaza Saint Michelle).
 */

const TZ = "America/Santo_Domingo"; // UTC-4 todo el año
const HORAS = ["08:00", "14:00", "18:00"];
/** Hora local de Santo Domingo → instante. */
const local = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-04:00`);

describe("siguienteSalida", () => {
  it("de madrugada espera a las 8:00 del mismo día", () => {
    expect(siguienteSalida(local("2026-12-10", "03:12"), HORAS, TZ)).toEqual(local("2026-12-10", "08:00"));
  });

  it("dentro de la hora siguiente a una de las horas, sale ya", () => {
    expect(siguienteSalida(local("2026-12-10", "08:00"), HORAS, TZ)).toBeNull();
    expect(siguienteSalida(local("2026-12-10", "14:20"), HORAS, TZ)).toBeNull();
    expect(siguienteSalida(local("2026-12-10", "18:59"), HORAS, TZ)).toBeNull();
  });

  it("entre horas espera a la siguiente", () => {
    expect(siguienteSalida(local("2026-12-10", "09:00"), HORAS, TZ)).toEqual(local("2026-12-10", "14:00"));
    expect(siguienteSalida(local("2026-12-10", "15:30"), HORAS, TZ)).toEqual(local("2026-12-10", "18:00"));
  });

  it("de noche pasa al día siguiente a las 8:00", () => {
    expect(siguienteSalida(local("2026-12-10", "21:45"), HORAS, TZ)).toEqual(local("2026-12-11", "08:00"));
  });

  it("la ventana de una hora cruza la medianoche", () => {
    expect(siguienteSalida(local("2026-12-11", "00:10"), ["23:30"], TZ)).toBeNull();
    expect(siguienteSalida(local("2026-12-11", "00:40"), ["23:30"], TZ)).toEqual(local("2026-12-11", "23:30"));
  });

  it("sin horario, siempre ya", () => {
    expect(siguienteSalida(local("2026-12-10", "03:00"), null, TZ)).toBeNull();
    expect(siguienteSalida(local("2026-12-10", "03:00"), [], TZ)).toBeNull();
  });
});

describe("leerHoras", () => {
  it("acepta 24 h, horas sueltas y a. m./p. m.; ordena y quita repetidas", () => {
    expect(leerHoras("18:00, 8, 2 pm; 14:00")).toEqual({ ok: true, horas: ["08:00", "14:00", "18:00"] });
    expect(leerHoras("12 am, 12 p. m., 6:30 PM")).toEqual({ ok: true, horas: ["00:00", "12:00", "18:30"] });
  });

  it("vacío = sin horario", () => {
    expect(leerHoras("  ")).toEqual({ ok: true, horas: [] });
  });

  it("rechaza lo que no es una hora", () => {
    expect(leerHoras("8:00, mañana").ok).toBe(false);
    expect(leerHoras("25:00").ok).toBe(false);
    expect(leerHoras("13 pm").ok).toBe(false);
  });

  it("normalizarHoras descarta lo inválido y vacío es null", () => {
    expect(normalizarHoras(["18:00", "bad", "08:00", "08:00"])).toEqual(["08:00", "18:00"]);
    expect(normalizarHoras([])).toBeNull();
    expect(horaLegible("08:00")).toBe("8:00 a. m.");
    expect(horaLegible("18:30")).toBe("6:30 p. m.");
    expect(horaLegible("00:00")).toBe("12:00 a. m.");
  });
});

describe("esSeguimiento", () => {
  const now = local("2026-12-10", "03:00");
  it("una respuesta a lo que el cliente acaba de escribir no es un recordatorio", () => {
    expect(esSeguimiento(new Date(now.getTime() - 2 * 60_000), now)).toBe(false);
    expect(esSeguimiento(new Date(now.getTime() - 59 * 60_000), now)).toBe(false);
  });
  it("tras una hora o más de silencio, sí", () => {
    expect(esSeguimiento(new Date(now.getTime() - 4 * 3_600_000), now)).toBe(true);
    expect(esSeguimiento(null, now)).toBe(true);
  });
});

describe("motivoParaNoEnviar", () => {
  const base = {
    retenidoEn: local("2026-12-10", "03:00"),
    ultimoEntrante: local("2026-12-09", "23:00"),
    aiEnabled: true,
    handoffAt: null,
    agenteEncendido: true,
    isTest: false,
  };
  it("todo en orden: se envía", () => {
    expect(motivoParaNoEnviar(base)).toBeNull();
  });
  it("si el cliente escribió después, sobra", () => {
    expect(motivoParaNoEnviar({ ...base, ultimoEntrante: local("2026-12-10", "07:30") })).toBe("cliente_escribio");
  });
  it("si un humano tomó la conversación o se apagó el agente, no", () => {
    expect(motivoParaNoEnviar({ ...base, aiEnabled: false })).toBe("ia_pausada");
    expect(motivoParaNoEnviar({ ...base, handoffAt: new Date() })).toBe("ia_pausada");
    expect(motivoParaNoEnviar({ ...base, agenteEncendido: false })).toBe("agente_apagado");
    expect(motivoParaNoEnviar({ ...base, isTest: true })).toBe("prueba");
  });
});

/* ---------------- La ruta del cerebro: retiene o envía ---------------- */

const estado = vi.hoisted(() => ({
  conv: {} as Record<string, unknown>,
  retenido: null as null | { id: string; sendAt: Date },
  enviados: [] as unknown[],
  retenerCon: [] as unknown[],
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit"]) builder[m] = () => builder;
  (builder as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve([estado.conv]);
  return { ...actual, getDb: () => builder };
});
vi.mock("@/server/bot/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/bot/auth")>();
  return { ...actual, requireBotKey: () => null, resolveInstanceOrg: async () => "org_1" };
});
vi.mock("@/server/recordatorios/retener", () => ({
  retenerSiFueraDeHora: async (input: unknown) => {
    estado.retenerCon.push(input);
    return estado.retenido;
  },
}));
vi.mock("@/server/inbox/send", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/inbox/send")>();
  return {
    ...actual,
    sendText: async (input: unknown) => {
      estado.enviados.push(input);
      return { messageId: "msg_1" };
    },
  };
});

async function mandar(text = "Buen día, pudo pensarlo?") {
  const { POST } = await import("@/app/api/bot/messages/route");
  const res = await POST(
    new Request("http://x/api/bot/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "cv_1", text }),
    })
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/bot/messages con horario de recordatorios", () => {
  const ultimo = new Date("2026-12-09T23:00:00-04:00");
  beforeEach(() => {
    estado.conv = { aiEnabled: true, handoffAt: null, isTest: false, lastInboundAt: ultimo };
    estado.retenido = null;
    estado.enviados = [];
    estado.retenerCon = [];
  });

  it("fuera de hora: no envía, lo guarda y dice cuándo saldrá", async () => {
    const sendAt = new Date("2026-12-10T12:00:00.000Z");
    estado.retenido = { id: "hfu_1", sendAt };
    const r = await mandar();
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ messageId: "hfu_1", status: "scheduled", sendAt: sendAt.toISOString() });
    expect(estado.enviados).toHaveLength(0);
    expect(estado.retenerCon[0]).toMatchObject({
      organizationId: "org_1",
      conversationId: "cv_1",
      texto: "Buen día, pudo pensarlo?",
      ultimoEntrante: ultimo,
    });
  });

  it("si no hay que retenerlo, sale como siempre", async () => {
    const r = await mandar();
    expect(r).toEqual({ status: 200, json: { messageId: "msg_1" } });
    expect(estado.enviados).toHaveLength(1);
  });

  it("con la IA en pausa ni se retiene: 409 como siempre", async () => {
    estado.conv = { ...estado.conv, aiEnabled: false };
    const r = await mandar();
    expect(r.status).toBe(409);
    expect(estado.retenerCon).toHaveLength(0);
  });
});
