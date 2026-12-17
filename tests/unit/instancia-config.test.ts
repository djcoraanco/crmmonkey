import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leerConfigInstancia, type ConfigInstancia } from "@/server/instancia/config";
import { bloqueoDelDia, sembrarInstancia, type PuertoInstancia } from "@/server/instancia/semilla";
import { buildCandidateSlots, filterFreeSlots } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";
import { leerConfigSuperadmin } from "@/server/auth/superadmin-seed";

/**
 * Marca blanca — el archivo de la instancia: se valida entero, resuelve sus
 * archivos y la semilla solo llena lo que falta.
 */

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const sinArchivos = () => null;

function ok(json: unknown, leer: (r: string) => string | null = sinArchivos): ConfigInstancia {
  const r = leerConfigInstancia(json, leer);
  if (!r.ok) throw new Error(r.errores.join("; "));
  return r.config;
}

describe("leerConfigInstancia", () => {
  it("un objeto vacío es válido y no crea nada", () => {
    const c = ok({});
    expect(c.conocimiento).toEqual([]);
    expect(c.agente).toBeUndefined();
    expect(c.agenda).toBeUndefined();
  });

  it("el ejemplo del repo es válido", () => {
    const dir = path.join(RAIZ, "config");
    const json = JSON.parse(readFileSync(path.join(dir, "instancia.example.json"), "utf8"));
    const c = ok(json, (rel) => readFileSync(path.join(dir, rel), "utf8"));
    expect(c.agente?.instructions).toContain("# Agente de [NOMBRE DEL NEGOCIO]");
    expect(c.etapas?.[0]).toEqual({ name: "Nuevo", kind: "open", capiEvent: "Lead" });
  });

  it("resuelve las instrucciones y el conocimiento desde archivos", () => {
    const archivos: Record<string, string> = { "a.md": "Instrucciones\r\nlargas", "kb.md": "Escenario 1" };
    const c = ok(
      {
        agente: { nombre: "Coach", instruccionesArchivo: "a.md" },
        conocimiento: [{ archivo: "kb.md" }, { pregunta: "Dónde?", respuesta: "Aquí" }],
      },
      (r) => archivos[r] ?? null
    );
    expect(c.agente?.instructions).toBe("Instrucciones\nlargas");
    expect(c.agente?.reactivateAfterHours).toBe(24);
    expect(c.conocimiento.map((e) => e.kind)).toEqual(["block", "qa"]);
  });

  it("un archivo que falta, un evento de Meta desconocido o una lista sin opciones son errores", () => {
    const r = leerConfigInstancia(
      {
        agente: { nombre: "X", instruccionesArchivo: "no-existe.md" },
        campos: [{ etiqueta: "Nivel", tipo: "select" }],
      },
      sinArchivos
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errores.join(" ")).toMatch(/no-existe\.md/);
    expect(!r.ok && r.errores.join(" ")).toMatch(/necesita opciones/);
    expect(leerConfigInstancia({ etapas: [{ nombre: "A", eventoMeta: "Otro" }] }, sinArchivos).ok).toBe(false);
    expect(leerConfigInstancia({ desconocida: 1 }, sinArchivos).ok).toBe(false);
  });

  it("montos en unidades → centavos; claves de campo normalizadas; atajos normalizados", () => {
    const c = ok({
      servicios: [
        { categoria: "Coaching", nombre: "Evaluación", precio: { tipo: "fixed", monto: 50, moneda: "usd" } },
        { categoria: "Coaching", nombre: "Plan", precio: { tipo: "quote_required" } },
      ],
      campos: [{ etiqueta: "Horario preferido", tipo: "text" }],
      respuestasRapidas: [{ atajo: "/Ubicación", texto: "Aquí" }],
    });
    expect(c.servicios[0]).toMatchObject({ priceCents: 5000, currency: "USD", pricingType: "fixed" });
    expect(c.servicios[1]?.priceCents).toBeNull();
    expect(c.campos[0]?.key).toBe("horario_preferido");
    expect(c.respuestasRapidas[0]?.atajo).toBe("ubicacion");
  });

  it("valida la zona horaria y el horario", () => {
    expect(leerConfigInstancia({ zonaHoraria: "Marte/Olympus" }, sinArchivos).ok).toBe(false);
    expect(leerConfigInstancia({ agenda: { horario: { mon: [{ start: "18:00", end: "09:00" }] } } }, sinArchivos).ok).toBe(
      false
    );
    expect(ok({ zonaHoraria: "America/Santo_Domingo" }).agenda?.timezone).toBe("America/Santo_Domingo");
  });
});

describe("leerConfigSuperadmin con la instancia", () => {
  const base = { SUPERADMIN_EMAIL: "a@b.co", SUPERADMIN_PASSWORD: "12345678" };
  const inst = ok({
    organizacion: "Estudio Demo",
    negocio: "entrenamiento personalizado",
    marca: { nombre: "Estudio Demo", moneda: "DOP" },
    agente: { nombre: "Asistente", instrucciones: "Agenda evaluaciones" },
    etapas: [{ nombre: "Nuevo", eventoMeta: "Lead" }],
  });

  it("toma organización, giro, marca, etapas y perfil del archivo", () => {
    const r = leerConfigSuperadmin(base, inst);
    expect(r.ok && r.config.orgName).toBe("Estudio Demo");
    expect(r.ok && r.config.negocio).toBe("entrenamiento personalizado");
    expect(r.ok && r.config.marca).toEqual({ name: "Estudio Demo", currency: "DOP" });
    expect(r.ok && r.config.etapas?.[0]?.name).toBe("Nuevo");
    expect(r.ok && r.config.perfil?.instructions).toBe("Agenda evaluaciones");
  });

  it("el entorno gana sobre el archivo", () => {
    const r = leerConfigSuperadmin({ ...base, SUPERADMIN_ORG_NAME: "Otro", BRAND_CURRENCY: "USD" }, inst);
    expect(r.ok && r.config.orgName).toBe("Otro");
    expect(r.ok && r.config.marca?.currency).toBe("USD");
    expect(r.ok && r.config.marca?.name).toBe("Estudio Demo");
  });
});

function puertoEnMemoria() {
  const s = {
    kb: [] as unknown[],
    campos: [] as string[],
    servicios: [] as { category: string; name: string; currency: string }[],
    atajos: [] as string[],
    agenda: null as unknown,
    instrucciones: null as string | null,
    tono: null as string | null,
    nombres: null as { organizacion?: string; marca?: string } | null,
    cerrados: [] as string[],
    registro: null as Awaited<ReturnType<PuertoInstancia["registro"]>>,
  };
  const puerto: PuertoInstancia = {
    registro: async () => s.registro,
    guardarRegistro: async (_o, r) => {
      s.registro = r;
    },
    contarKb: async () => s.kb.length,
    reemplazarKb: async (_o, e) => {
      s.kb = [...e];
    },
    reemplazarAgente: async (_o, a) => {
      s.instrucciones = a.instructions;
      s.tono = a.tone;
      return true;
    },
    crearKb: async (_o, e) => void s.kb.push(...e),
    clavesDeCampos: async () => s.campos,
    crearCampos: async (_o, c) => void s.campos.push(...c.map((x) => x.key)),
    servicios: async () => s.servicios,
    crearServicios: async (_o, sv) => void s.servicios.push(...sv),
    atajos: async () => s.atajos,
    crearRespuestas: async (_o, q) => void s.atajos.push(...q.map((x) => x.atajo)),
    tieneAgenda: async () => s.agenda !== null,
    crearAgenda: async (_o, a) => {
      s.agenda = a;
    },
    reemplazarAgenda: async (_o, a) => {
      s.agenda = a;
    },
    cerrarDias: async (_o, f) => s.cerrados.push(...f),
    renombrar: async (_o, n) => {
      s.nombres = n;
    },
  };
  return { puerto, s };
}

describe("límite de las instrucciones", () => {
  it("rechaza un archivo de conocimiento más largo que un bloque de la app", () => {
    const r = leerConfigInstancia({ conocimiento: [{ archivo: "k.md" }] }, () => "y".repeat(8001));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(" ")).toContain("Divídelo");
  });

  it("rechaza instrucciones más largas de lo que Ajustes → Agente deja guardar", () => {
    const largo = "x".repeat(8001);
    const r = leerConfigInstancia({ agente: { nombre: "A", instruccionesArchivo: "a.md" } }, () => largo);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(" ")).toContain("8001 caracteres");
  });
});

describe("sembrarInstancia", () => {
  const cfg = ok({
    zonaHoraria: "America/Santo_Domingo",
    conocimiento: [{ bloque: "Ubicación" }],
    campos: [{ etiqueta: "Objetivo", tipo: "text" }],
    servicios: [{ categoria: "C", nombre: "Evaluación", precio: { tipo: "fixed", monto: 50, moneda: "USD" } }, { categoria: "C", nombre: "Plan", precio: { tipo: "from", monto: 10000 } }],
    respuestasRapidas: [{ atajo: "ubicacion", texto: "Aquí" }],
  });

  it("la primera vez crea todo, con la moneda por defecto donde no se dijo", async () => {
    const { puerto, s } = puertoEnMemoria();
    const r = await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    expect(r).toEqual({ conocimiento: 1, campos: 1, servicios: 2, respuestasRapidas: 1, agenda: "creada" });
    expect(s.servicios.map((x) => x.currency)).toEqual(["USD", "DOP"]);
    expect(s.agenda).toMatchObject({ timezone: "America/Santo_Domingo" });
  });

  it("re-ejecutarla no duplica ni pisa nada", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    const r = await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    expect(r).toEqual({ conocimiento: "existente", campos: 0, servicios: 0, respuestasRapidas: 0, agenda: "existente" });
    expect([s.kb.length, s.campos.length, s.servicios.length, s.atajos.length]).toEqual([1, 1, 2, 1]);
  });

  it("lo que el dueño borró o renombró no reaparece al reiniciar", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    s.kb = [];
    s.campos = [];
    s.servicios = [{ category: "C", name: "Evaluación inicial", currency: "USD" }];
    s.atajos = [];
    const r = await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    expect(r).toEqual({ conocimiento: "existente", campos: 0, servicios: 0, respuestasRapidas: 0, agenda: "existente" });
    expect([s.kb.length, s.campos.length, s.servicios.length, s.atajos.length]).toEqual([0, 0, 1, 0]);
  });

  it("subir la revisión reemplaza una vez las instrucciones y el conocimiento", async () => {
    const { puerto, s } = puertoEnMemoria();
    const conAgente = { ...cfg, agente: { name: "A", tone: null, greeting: null, instructions: "v1", escalationRules: null, reactivateAfterHours: 24 } };
    await sembrarInstancia(puerto, "org_1", conAgente, "DOP");
    expect(s.instrucciones).toBeNull(); // sin revisión, la app manda
    s.kb = [{ editado: "por el dueño" }];

    const v2 = { ...conAgente, revision: 2, agente: { ...conAgente.agente, instructions: "v2", tone: "cercano" } };
    const r = await sembrarInstancia(puerto, "org_1", v2, "DOP");
    expect(r.revision).toBe(2);
    expect(s.instrucciones).toBe("v2");
    expect(s.tono).toBe("cercano");
    expect(s.kb).toEqual(cfg.conocimiento);
    expect(r.agenda).toBe("creada");
    expect(s.nombres).toBeNull(); // el archivo no trae nombre: no se toca

    // El siguiente arranque con la misma revisión ya no toca nada.
    s.instrucciones = "editado en la app";
    const otra = await sembrarInstancia(puerto, "org_1", v2, "DOP");
    expect(otra.revision).toBeUndefined();
    expect(s.instrucciones).toBe("editado en la app");
  });

  it("lo que se añade después al archivo sí se siembra", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarInstancia(puerto, "org_1", cfg, "DOP");
    const nuevo = { ...cfg, respuestasRapidas: [...cfg.respuestasRapidas, { atajo: "precio", texto: "Desde" }] };
    const r = await sembrarInstancia(puerto, "org_1", nuevo, "DOP");
    expect(r.respuestasRapidas).toBe(1);
    expect(s.atajos).toEqual(["ubicacion", "precio"]);
  });
});

describe("subir la revisión también renombra el negocio y la marca", () => {
  it("pone organizacion y marca.nombre del archivo, una sola vez", async () => {
    const { puerto, s } = puertoEnMemoria();
    const base = ok({ organizacion: "Viejo", marca: { nombre: "Viejo" }, conocimiento: [] });
    await sembrarInstancia(puerto, "org_1", base, "DOP");
    expect(s.nombres).toBeNull(); // sin revisión nueva, manda la app

    const v2 = ok({ revision: 2, organizacion: "Plaza Central", marca: { nombre: "Plaza Central" }, conocimiento: [] });
    await sembrarInstancia(puerto, "org_1", v2, "DOP");
    expect(s.nombres).toEqual({ organizacion: "Plaza Central", marca: "Plaza Central" });

    s.nombres = null;
    await sembrarInstancia(puerto, "org_1", v2, "DOP");
    expect(s.nombres).toBeNull();
  });
});

describe("080 — horas de los recordatorios en el archivo", () => {
  it("se leen ordenadas y llegan al agente; ausentes no tocan lo de la app", () => {
    const con = ok({ agente: { nombre: "A", horasDeRecordatorios: ["18:00", "08:00", "14:00"] } });
    expect(con.agente?.followUpTimes).toEqual(["08:00", "14:00", "18:00"]);
    const vacio = ok({ agente: { nombre: "A", horasDeRecordatorios: [] } });
    expect(vacio.agente?.followUpTimes).toBeNull();
    const sin = ok({ agente: { nombre: "A" } });
    expect(sin.agente && "followUpTimes" in sin.agente).toBe(false);
  });

  it("rechaza una hora mal escrita", () => {
    const r = leerConfigInstancia({ agente: { nombre: "A", horasDeRecordatorios: ["8am"] } }, () => null);
    expect(r.ok).toBe(false);
  });
});

describe("días cerrados (feriados)", () => {
  const TZ = "America/Santo_Domingo";
  const horario = { fri: [{ start: "05:30", end: "12:30" }, { start: "15:00", end: "19:00" }] };

  it("cada fecha se bloquea una sola vez, sin subir la revisión", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarInstancia(puerto, "org_1", ok({ zonaHoraria: TZ }), "DOP");
    const una = ok({ zonaHoraria: TZ, agenda: { diasCerrados: ["2026-12-25"] } });
    expect((await sembrarInstancia(puerto, "org_1", una, "DOP")).diasCerrados).toBe(1);
    expect((await sembrarInstancia(puerto, "org_1", una, "DOP")).diasCerrados).toBeUndefined();
    const dos = ok({ zonaHoraria: TZ, agenda: { diasCerrados: ["2026-12-25", "2027-01-01"] } });
    await sembrarInstancia(puerto, "org_1", dos, "DOP");
    expect(s.cerrados).toEqual(["2026-12-25", "2027-01-01"]);
  });

  it("el bloqueo deja el día sin ningún hueco, y el anterior intacto", () => {
    const b = bloqueoDelDia("2026-12-25", horario, TZ)!;
    expect(b).toEqual({ inicio: new Date("2026-12-25T09:30:00Z"), minutos: 810 });
    const settings = { ...DEFAULT_CALENDAR_SETTINGS, weeklyHours: horario, timezone: TZ, slotMinutes: 30, startEveryMinutes: 15 };
    const ocupado = [{ startUtc: b.inicio.toISOString(), endUtc: new Date(b.inicio.getTime() + b.minutos * 60_000).toISOString() }];
    const libres = (f: string) =>
      filterFreeSlots(buildCandidateSlots(settings, f, f), ocupado, { now: new Date("2026-12-17T12:00:00Z"), minNoticeHours: 2, timezone: TZ }).length;
    expect(buildCandidateSlots(settings, "2026-12-25", "2026-12-25").length).toBeGreaterThan(0);
    expect(libres("2026-12-25")).toBe(0);
    expect(libres("2026-12-18")).toBeGreaterThan(0);
  });

  it("un día que no se abre no necesita bloqueo, y una fecha falsa se rechaza", () => {
    expect(bloqueoDelDia("2026-12-26", horario, TZ)).toBeNull();
    for (const d of ["2026-02-31", "25/12/2026"]) {
      expect(leerConfigInstancia({ agenda: { diasCerrados: [d] } }, sinArchivos).ok).toBe(false);
    }
  });
});
