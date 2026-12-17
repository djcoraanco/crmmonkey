import { describe, expect, it } from "vitest";
import { expandWorkingDayToUtc, timeInTz } from "@/lib/time/slots";
import { filterFreeSlots } from "@/server/agenda/availability";
import { normalizarInicio } from "@/server/agenda/settings";
import { armarHuecos, horasNombradas } from "@/server/agenda/spread";

/**
 * Citas de 30 min que pueden empezar cada 15: quien no puede a las 9:30 pero
 * sí a las 9:15 agenda 9:15–9:45, y lo que se cruza deja de ofrecerse.
 */

const TZ = "America/Santo_Domingo"; // UTC-4, sin horario de verano
const DIA = "2026-12-08"; // martes
const horas = (slots: { startUtc: string }[]) => slots.map((s) => timeInTz(s.startUtc, TZ));

describe("expandWorkingDayToUtc con inicio cada N minutos", () => {
  it("sin inicio propio, una cita tras otra (como siempre)", () => {
    const s = expandWorkingDayToUtc(DIA, [{ start: "09:30", end: "11:00" }], TZ, 30, 0);
    expect(horas(s)).toEqual(["09:30", "10:00", "10:30"]);
  });

  it("cada 15 min: todos los inicios que caben completos", () => {
    const s = expandWorkingDayToUtc(DIA, [{ start: "09:30", end: "11:00" }], TZ, 30, 0, 15);
    expect(horas(s)).toEqual(["09:30", "09:45", "10:00", "10:15", "10:30"]);
    expect(Date.parse(s[0]!.endUtc) - Date.parse(s[0]!.startUtc)).toBe(30 * 60_000);
  });
});

describe("una cita a las 9:15 ocupa lo que se cruza", () => {
  const candidatos = expandWorkingDayToUtc(DIA, [{ start: "08:30", end: "10:30" }], TZ, 30, 0, 15);
  const cita = candidatos.find((c) => timeInTz(c.startUtc, TZ) === "09:15")!;
  const opts = { now: new Date("2026-12-01T00:00:00Z"), minNoticeHours: 0, timezone: TZ };

  it("quita 9:00, 9:15 y 9:30; deja 8:45 y 9:45", () => {
    const libres = horas(filterFreeSlots(candidatos, [cita], opts));
    expect(libres).toEqual(["08:30", "08:45", "09:45", "10:00"]);
  });

  it("con 15 min de respiro, también 8:45 y 9:45 quedan fuera", () => {
    const libres = horas(filterFreeSlots(candidatos, [cita], { ...opts, bufferMinutes: 15 }));
    expect(libres).toEqual(["08:30", "10:00"]);
  });
});

describe("normalizarInicio", () => {
  it("vacío, 0 o negativo ⇒ al terminar la anterior; si no, dentro de límites", () => {
    expect(normalizarInicio(null)).toBeNull();
    expect(normalizarInicio(0)).toBeNull();
    expect(normalizarInicio(-5)).toBeNull();
    expect(normalizarInicio(15)).toBe(15);
    expect(normalizarInicio(2)).toBe(5);
    expect(normalizarInicio(999)).toBe(240);
  });
});

describe("un día con más horas de las que Nea guarda (24)", () => {
  const lunes = "2026-12-07";
  const now = new Date("2026-12-06T12:00:00Z");
  const candidatos = expandWorkingDayToUtc(
    lunes,
    [
      { start: "05:30", end: "12:30" },
      { start: "15:00", end: "19:00" },
    ],
    TZ,
    30,
    0,
    15
  );
  const todos = filterFreeSlots(candidatos, [], { now, minNoticeHours: 2, timezone: TZ });
  const pedir = (...textos: string[]) =>
    horas(
      armarHuecos({
        todos, timezone: TZ, now, maxDaysAhead: 14, limit: 12, perDay: 3, date: lunes,
        nombradas: horasNombradas(textos),
      }).slots
    );

  it("nunca pasa de 24, y trae la mañana y la tarde enteras cada media hora", () => {
    expect(todos).toHaveLength(42);
    const h = pedir();
    expect(h).toHaveLength(24);
    expect(h).toEqual([...h].sort());
    expect(h).toEqual(expect.arrayContaining(["05:30", "09:00", "12:00", "15:00", "16:30", "18:00", "18:30"]));
  });

  it("la hora que el cliente nombró va siempre", () => {
    for (const t of ["Puedo de 9:15 a 9:45", "a las 9 y cuarto", "9.15 am"]) {
      const h = pedir(t);
      expect(h).toContain("09:15");
      expect(h).toHaveLength(24);
      expect(h).toContain("18:30");
    }
    expect(pedir("a las 4:45 de la tarde")).toContain("16:45");
    expect(pedir("un cuarto para las 9")).toContain("08:45");
  });

  it("un precio o un teléfono no son una hora", () => {
    expect([...horasNombradas(["RD$10.000", "809-555-0123", "tengo 35 años"])]).toEqual([]);
  });
});

describe("sin fecha, el reparto no se queda en la mañana", () => {
  it("lunes de Plaza Saint Michelle: 3 horas a lo largo del día, la tarde incluida", () => {
    const lunes = "2026-12-07";
    const candidatos = expandWorkingDayToUtc(
      lunes,
      [
        { start: "05:30", end: "12:30" },
        { start: "15:00", end: "19:00" },
      ],
      TZ,
      30,
      0,
      15
    );
    const now = new Date("2026-12-06T12:00:00Z");
    const todos = filterFreeSlots(candidatos, [], { now, minNoticeHours: 2, timezone: TZ });
    const { slots } = armarHuecos({ todos, timezone: TZ, now, maxDaysAhead: 14, limit: 12, perDay: 3, days: 5 });
    const delLunes = horas(slots.filter((s) => s.dayIso === lunes));
    expect(delLunes[0]).toBe("05:30");
    expect(delLunes.at(-1)).toBe("18:30");
    expect(delLunes.some((h) => h >= "15:00")).toBe(true);
  });
});
