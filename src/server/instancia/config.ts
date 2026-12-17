import { z } from "zod";
import { esHora, MAX_HORAS, normalizarHoras } from "@/lib/recordatorios";
import { CAPI_EVENTS } from "@/lib/capi-events";
import { claveDeEtiqueta, FIELD_TYPES, type FieldType } from "@/lib/custom-fields";
import { isValidHex } from "@/lib/branding";
import { isCurrency, type Currency } from "@/lib/money";
import { normalizarAtajo } from "@/lib/respuestas-rapidas";
import type { ServicioSemilla } from "@/lib/services";

/**
 * Marca blanca — Configuración de la instancia desde un archivo
 * (`config/instancia.json`, o la ruta de `INSTANCE_CONFIG`).
 *
 * Un despliegue por negocio: lo que distingue a uno de otro (nombre, marca,
 * zona horaria, agente, conocimiento, etapas, campos, servicios, respuestas
 * rápidas) vive en ese archivo, versionado con el repo del cliente. La
 * semilla lo aplica al arrancar SOLO sobre lo que está vacío o falta: lo que
 * el dueño edite después en la app nunca se pisa.
 *
 * Los textos largos pueden ir en archivos aparte (`instruccionesArchivo`,
 * `archivo` en el conocimiento), con rutas relativas al JSON.
 *
 * Todo es puro salvo `leerArchivo`, que inyecta quien llama.
 */

const DIAS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type Dia = (typeof DIAS)[number];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Los mismos topes de Ajustes → Agente (`src/server/http/agent-profile.ts`):
 * un perfil sembrado más largo no se podría volver a guardar desde la app.
 */
export const MAX_INSTRUCCIONES = 8000;
/** El de un bloque de conocimiento en Ajustes → Conocimiento. */
export const MAX_BLOQUE = 8000;

/** AAAA-MM-DD y que exista en el calendario (2026-02-31 no). */
function esFecha(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

const texto = (max: number) => z.string().trim().min(1).max(max);

const intervaloSchema = z
  .object({ start: z.string().regex(HORA), end: z.string().regex(HORA) })
  .refine((i) => i.start < i.end, "el inicio debe ser antes del fin");

const esquema = z
  .object({
    /**
     * Súbela (2, 3…) para que el siguiente arranque REEMPLACE el agente
     * (tono, saludo, instrucciones…), todo el conocimiento y la agenda
     * (horario, duración…) con los del archivo,
     * aunque ya existan. Sin subirla, la app manda (solo se llena lo que falta).
     */
    revision: z.number().int().min(1).max(100000).optional(),
    organizacion: texto(80).optional(),
    negocio: texto(400).optional(),
    marca: z
      .object({
        nombre: texto(30).optional(),
        acento: z.string().trim().refine(isValidHex, "hex de 6 dígitos").optional(),
        moneda: z.string().trim().toUpperCase().refine(isCurrency, "moneda no admitida").optional(),
      })
      .optional(),
    zonaHoraria: z
      .string()
      .trim()
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "zona horaria inválida")
      .optional(),
    agenda: z
      .object({
        horario: z.partialRecord(z.enum(DIAS), z.array(intervaloSchema).max(6)).optional(),
        duracionMinutos: z.number().int().min(10).max(240).optional(),
        /** Cada cuántos minutos puede empezar una cita (9:00, 9:15…). */
        inicioCadaMinutos: z.number().int().min(5).max(240).optional(),
        avisoMinimoHoras: z.number().int().min(0).max(168).optional(),
        diasAdelante: z.number().int().min(1).max(60).optional(),
        /** Feriados y días sin citas (AAAA-MM-DD): se bloquean una vez en la agenda. */
        diasCerrados: z
          .array(z.string().trim().refine(esFecha, "fecha AAAA-MM-DD, p. ej. 2026-12-25"))
          .max(100)
          .optional(),
      })
      .optional(),
    agente: z
      .object({
        nombre: texto(60),
        tono: texto(500).optional(),
        saludo: texto(1000).optional(),
        instrucciones: texto(MAX_INSTRUCCIONES).optional(),
        instruccionesArchivo: texto(200).optional(),
        reglasDeEscalado: texto(4000).optional(),
        reactivarTrasHoras: z.number().int().min(1).max(720).nullable().optional(),
        /** 080 — HH:MM (24 h) a las que pueden salir los recordatorios; [] = a cualquier hora. */
        horasDeRecordatorios: z
          .array(z.string().trim().refine(esHora, "hora HH:MM de 24 h, p. ej. 08:00"))
          .max(MAX_HORAS)
          .optional(),
      })
      .optional(),
    etapas: z
      .array(
        z.object({
          nombre: texto(60),
          tipo: z.enum(["open", "won", "lost"]).default("open"),
          eventoMeta: z.enum(CAPI_EVENTS).nullable().optional(),
        })
      )
      .min(1)
      .max(20)
      .optional(),
    conocimiento: z
      .array(
        z.union([
          z.object({ pregunta: texto(500), respuesta: texto(4000) }),
          z.object({ bloque: texto(MAX_BLOQUE) }),
          z.object({ archivo: texto(200) }),
        ])
      )
      .max(200)
      .optional(),
    campos: z
      .array(
        z.object({
          etiqueta: texto(80),
          clave: texto(48).optional(),
          tipo: z.enum(FIELD_TYPES),
          opciones: z.array(texto(80)).max(100).optional(),
          obligatorio: z.boolean().optional(),
        })
      )
      .max(50)
      .optional(),
    servicios: z
      .array(
        z.object({
          categoria: texto(80),
          nombre: texto(120),
          descripcion: texto(2000).optional(),
          especificaciones: texto(2000).optional(),
          precio: z
            .object({
              tipo: z.enum(["fixed", "from", "quote_required"]),
              monto: z.number().min(0).optional(),
              moneda: z.string().trim().toUpperCase().refine(isCurrency, "moneda no admitida").optional(),
            })
            .refine((p) => p.tipo === "quote_required" || p.monto !== undefined, "falta el monto"),
          unidad: texto(60).optional(),
          entrega: texto(80).optional(),
        })
      )
      .max(200)
      .optional(),
    respuestasRapidas: z
      .array(z.object({ atajo: texto(40), texto: texto(4096) }))
      .max(200)
      .optional(),
  })
  .strict();

export type EntradaKb = { kind: "qa" | "block"; question: string | null; answer: string | null; content: string | null };

export type CampoSemilla = {
  key: string;
  label: string;
  fieldType: FieldType;
  options: string[];
  required: boolean;
};

export type AgendaSemilla = {
  weeklyHours?: Partial<Record<Dia, { start: string; end: string }[]>>;
  slotMinutes?: number;
  startEveryMinutes?: number;
  minNoticeHours?: number;
  maxDaysAhead?: number;
  timezone?: string;
};

export type ConfigInstancia = {
  revision?: number;
  organizacion?: string;
  negocio?: string;
  marca?: { name?: string; accent?: string; currency?: Currency };
  agenda?: AgendaSemilla;
  /** Fechas AAAA-MM-DD que se bloquean en la agenda. */
  diasCerrados?: string[];
  agente?: {
    name: string;
    tone: string | null;
    greeting: string | null;
    instructions: string | null;
    escalationRules: string | null;
    reactivateAfterHours: number | null;
    /** 080 — Ausente: no se toca lo que haya en Ajustes → Agente. */
    followUpTimes?: string[] | null;
  };
  etapas?: { name: string; kind: "open" | "won" | "lost"; capiEvent: string | null }[];
  conocimiento: EntradaKb[];
  campos: CampoSemilla[];
  servicios: ServicioSemilla[];
  respuestasRapidas: { atajo: string; texto: string }[];
};

/**
 * Valida el JSON y resuelve los archivos referidos. Pura salvo `leerArchivo`
 * (ruta relativa → contenido, o null si no existe).
 */
export function leerConfigInstancia(
  json: unknown,
  leerArchivo: (ruta: string) => string | null
): { ok: true; config: ConfigInstancia } | { ok: false; errores: string[] } {
  const r = esquema.safeParse(json);
  if (!r.success) {
    return {
      ok: false,
      errores: r.error.issues.map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`),
    };
  }
  const c = r.data;
  const errores: string[] = [];
  const archivo = (ruta: string, donde: string): string | null => {
    const contenido = leerArchivo(ruta)?.replace(/\r\n?/g, "\n").trim() ?? null;
    if (!contenido) errores.push(`${donde}: no se encontró o está vacío «${ruta}»`);
    return contenido;
  };

  let agente: ConfigInstancia["agente"];
  if (c.agente) {
    const instrucciones = c.agente.instruccionesArchivo
      ? archivo(c.agente.instruccionesArchivo, "agente.instruccionesArchivo")
      : (c.agente.instrucciones ?? null);
    if (instrucciones && instrucciones.length > MAX_INSTRUCCIONES) {
      errores.push(
        `agente: las instrucciones tienen ${instrucciones.length} caracteres; el máximo es ${MAX_INSTRUCCIONES} ` +
          "(el de Ajustes → Agente). Pasa los ejemplos y escenarios a «conocimiento»."
      );
    }
    agente = {
      name: c.agente.nombre,
      tone: c.agente.tono ?? null,
      greeting: c.agente.saludo ?? null,
      instructions: instrucciones,
      escalationRules: c.agente.reglasDeEscalado ?? null,
      reactivateAfterHours: c.agente.reactivarTrasHoras === undefined ? 24 : c.agente.reactivarTrasHoras,
      ...(c.agente.horasDeRecordatorios !== undefined
        ? { followUpTimes: normalizarHoras(c.agente.horasDeRecordatorios) }
        : {}),
    };
  }

  const conocimiento: EntradaKb[] = [];
  for (const [i, e] of (c.conocimiento ?? []).entries()) {
    if ("pregunta" in e) {
      conocimiento.push({ kind: "qa", question: e.pregunta, answer: e.respuesta, content: null });
    } else if ("bloque" in e) {
      conocimiento.push({ kind: "block", question: null, answer: null, content: e.bloque });
    } else {
      const contenido = archivo(e.archivo, `conocimiento.${i}.archivo`);
      if (contenido && contenido.length > MAX_BLOQUE) {
        errores.push(
          `conocimiento.${i}.archivo: «${e.archivo}» tiene ${contenido.length} caracteres; el máximo de un bloque es ${MAX_BLOQUE}. Divídelo en varios archivos.`
        );
      }
      if (contenido) conocimiento.push({ kind: "block", question: null, answer: null, content: contenido });
    }
  }

  const campos: CampoSemilla[] = [];
  const claves = new Set<string>();
  for (const f of c.campos ?? []) {
    const key = claveDeEtiqueta(f.clave ?? f.etiqueta);
    if (claves.has(key)) {
      errores.push(`campos: clave repetida «${key}»`);
      continue;
    }
    claves.add(key);
    const esLista = f.tipo === "select" || f.tipo === "multiselect";
    if (esLista && !f.opciones?.length) errores.push(`campos.${key}: una lista necesita opciones`);
    campos.push({
      key,
      label: f.etiqueta,
      fieldType: f.tipo,
      options: esLista ? [...new Set(f.opciones ?? [])] : [],
      required: f.obligatorio ?? false,
    });
  }

  const servicios: ServicioSemilla[] = (c.servicios ?? []).map((s) => ({
    category: s.categoria,
    name: s.nombre,
    description: s.descripcion ?? null,
    specifications: s.especificaciones ?? null,
    pricingType: s.precio.tipo,
    priceCents:
      s.precio.tipo === "quote_required" || s.precio.monto === undefined
        ? null
        : Math.round(s.precio.monto * 100),
    currency: s.precio.moneda,
    unitLabel: s.unidad ?? null,
    deliveryTime: s.entrega ?? null,
  }));

  const respuestasRapidas: { atajo: string; texto: string }[] = [];
  for (const q of c.respuestasRapidas ?? []) {
    const atajo = normalizarAtajo(q.atajo);
    if (!atajo) {
      errores.push(`respuestasRapidas: atajo inválido «${q.atajo}»`);
      continue;
    }
    respuestasRapidas.push({ atajo, texto: q.texto });
  }

  if (errores.length) return { ok: false, errores };

  const agenda: AgendaSemilla | undefined =
    c.agenda || c.zonaHoraria
      ? {
          weeklyHours: c.agenda?.horario,
          slotMinutes: c.agenda?.duracionMinutos,
          startEveryMinutes: c.agenda?.inicioCadaMinutos,
          minNoticeHours: c.agenda?.avisoMinimoHoras,
          maxDaysAhead: c.agenda?.diasAdelante,
          timezone: c.zonaHoraria,
        }
      : undefined;

  const marca = c.marca
    ? {
        ...(c.marca.nombre ? { name: c.marca.nombre } : {}),
        ...(c.marca.acento ? { accent: c.marca.acento.toLowerCase() } : {}),
        ...(c.marca.moneda ? { currency: c.marca.moneda as Currency } : {}),
      }
    : undefined;

  return {
    ok: true,
    config: {
      ...(c.revision !== undefined ? { revision: c.revision } : {}),
      organizacion: c.organizacion,
      negocio: c.negocio,
      marca: marca && Object.keys(marca).length ? marca : undefined,
      agenda,
      agente,
      etapas: c.etapas?.map((e) => ({ name: e.nombre, kind: e.tipo, capiEvent: e.eventoMeta ?? null })),
      conocimiento,
      campos,
      servicios,
      respuestasRapidas,
      ...(c.agenda?.diasCerrados ? { diasCerrados: c.agenda.diasCerrados } : {}),
    },
  };
}
