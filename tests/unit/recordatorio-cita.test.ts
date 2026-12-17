import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { armarRecordatorio, normalizarWhatsapp } from "@/lib/recordatorio-cita";

/** 081 — Recordatorios de cita para n8n + Evolution API. */

const st = vi.hoisted(() => ({
  agenda: true,
  horas: [] as number[],
  marcas: [] as unknown[],
  existe: true,
  citas: [] as unknown[],
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => st.agenda,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/recordatorios", () => ({
  citasPorRecordar: async (_org: string, h: number) => {
    st.horas.push(h);
    return st.citas;
  },
  marcarRecordada: async (...a: unknown[]) => {
    st.marcas.push(a);
    return st.existe;
  },
}));
import { GET, POST } from "@/server/http/booking-reminders";

const RD = "America/Santo_Domingo";
const sesion = { userId: "u", organizationId: "org_1", role: "member" } as never;

describe("normalizarWhatsapp", () => {
  it.each([
    ["809-555-0123", "18095550123"],
    ["(829) 555 0123", "18295550123"],
    ["1 849 555 0123", "18495550123"],
    ["+1 809.555.0123", "18095550123"],
    ["0034 612 345 678", "34612345678"],
    ["+34 612345678", "34612345678"],
  ])("%s → %s", (raw, esperado) => expect(normalizarWhatsapp(raw, RD)).toBe(esperado));

  it.each([null, "", "555-0123", "no tengo", "809-555-0123 / 829-555-0199", "8095550123 y 8295550123"])(
    "%s no se adivina",
    (raw) => expect(normalizarWhatsapp(raw, RD)).toBeNull()
  );

  it("10 dígitos: el prefijo sale de la zona, y sin zona conocida no se adivina", () => {
    expect(normalizarWhatsapp("5512345678", "America/Mexico_City")).toBe("525512345678");
    expect(normalizarWhatsapp("5512345678", "Asia/Tokyo")).toBeNull();
  });
});

describe("armarRecordatorio", () => {
  const base = {
    bookingId: "bk_1",
    scheduledAt: new Date("2026-12-17T13:15:00Z"),
    nombre: "Ana",
    phone: null,
    timezone: RD,
    now: new Date("2026-12-16T22:00:00Z"),
  };
  it("trae fecha y hora en palabras, en la zona del negocio", () => {
    expect(
      armarRecordatorio({ ...base, valores: { whatsapp: "809-555-0123", correo_electronico: "ana@example.com" } })
    ).toMatchObject({
      startUtc: "2026-12-17T13:15:00.000Z",
      whatsapp: "18095550123",
      correo: "ana@example.com",
      fecha: expect.stringMatching(/^mañana jueves,? 17 de diciembre$/),
      hora: "9:15 a. m.",
    });
  });
  it("sin número en el campo, usa el del chat", () => {
    expect(armarRecordatorio({ ...base, phone: "18295550123", valores: {} }).whatsapp).toBe("18295550123");
  });
});

describe("GET/POST /api/v1/bookings/reminders", () => {
  beforeEach(() => Object.assign(st, { agenda: true, horas: [], marcas: [], existe: true, citas: [] }));
  const get = (qs = "") => GET(sesion, new Request(`https://crm.test/x${qs}`));
  const post = (b: unknown) =>
    POST(sesion, new Request("https://crm.test/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));

  it("separa las que no tienen WhatsApp utilizable", async () => {
    st.citas = [{ bookingId: "a", whatsapp: "1809" }, { bookingId: "b", whatsapp: null }];
    const json = await (await get()).json();
    expect(json).toEqual({ reminders: [st.citas[0]], sinWhatsapp: [st.citas[1]] });
    expect(st.horas).toEqual([24]);
  });
  it.each(["0", "169", "abc", "1.5"])("hours=%s → 422", async (h) => {
    expect((await get(`?hours=${h}`)).status).toBe(422);
    expect(st.horas).toEqual([]);
  });
  it("sin agenda no existe", async () => {
    st.agenda = false;
    expect((await get()).status).toBe(404);
  });
  it("marca la cita a esa hora; si se movió, 404", async () => {
    const b = { bookingId: "bk_1", startUtc: "2026-12-17T13:15:00.000Z" };
    expect((await post(b)).status).toBe(200);
    expect(st.marcas).toEqual([["org_1", "bk_1", new Date(b.startUtc)]]);
    st.existe = false;
    expect((await post(b)).status).toBe(404);
    expect((await post({ bookingId: "bk_1", startUtc: "mañana" })).status).toBe(422);
  });
});

describe("flujo de n8n", () => {
  const flujo = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../../docs/n8n/recordatorios-citas.json"), "utf8")
  ) as {
    nodes: { name: string; parameters: Record<string, string> }[];
    connections: Record<string, { main: { node: string }[][] }>;
  };
  const nodo = (n: string) => flujo.nodes.find((x) => x.name === n)!;

  it("todas las conexiones llegan a un nodo que existe", () => {
    const nombres = flujo.nodes.map((n) => n.name);
    for (const [de, c] of Object.entries(flujo.connections)) {
      expect(nombres).toContain(de);
      for (const x of c.main.flat()) expect(nombres).toContain(x.node);
    }
  });
  it("solo marca lo que sí salió: un envío fallido sigue sin marcarse", () => {
    const salidas = flujo.connections["Enviar por Evolution"]!.main;
    expect(salidas[0]![0]!.node).toBe("Marcar recordada");
    expect(salidas[1]![0]!.node).toBe("Esperar 20 s");
  });
  it("las expresiones arman el mensaje y la marca correctos", () => {
    const item = { bookingId: "bk_1", startUtc: "S", nombre: "Ana", whatsapp: "18095550123", fecha: "mañana", hora: "9:15 a. m." };
    const cfg = { crmUrl: "https://c", evolutionUrl: "https://e", instancia: "mi plaza", negocio: "Plaza" };
    const $ = (n: string) => (n === "Configuración" ? { first: () => ({ json: cfg }) } : { item: { json: item } });
    const evaluar = (e: string) =>
      e.replace(/^=/, "").replace(/\{\{([\s\S]+?)\}\}(?!\})/g, (_m, c: string) => String(new Function("$", "$json", `return (${c})`)($, item)));
    const envio = nodo("Enviar por Evolution").parameters;
    expect(evaluar(envio.url!)).toBe("https://e/message/sendText/mi%20plaza");
    expect(JSON.parse(evaluar(envio.jsonBody!))).toEqual({
      number: "18095550123",
      text: "Hola, Ana. Le recordamos su cita para mañana a las 9:15 a. m. en Plaza. Podrá asistir?",
    });
    const marca = nodo("Marcar recordada").parameters;
    expect(evaluar(marca.url!)).toBe("https://c/api/v1/bookings/reminders");
    expect(JSON.parse(evaluar(marca.jsonBody!))).toEqual({ bookingId: "bk_1", startUtc: "S" });
  });
});
