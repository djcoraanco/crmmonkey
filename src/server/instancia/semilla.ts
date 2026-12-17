import { count, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { newId } from "@/lib/db/ids";
import { llaveServicio, type ServicioSemilla } from "@/lib/services";
import { dayIsoInTz, weekdayKeyOf, zonedWallClockToUtc, type Interval } from "@/lib/time/slots";
import type { AgendaSemilla, CampoSemilla, ConfigInstancia, EntradaKb } from "./config";

/**
 * Marca blanca — Aplica lo del archivo de la instancia que no es del
 * superadmin: conocimiento, campos personalizados, servicios, respuestas
 * rápidas y agenda (zona horaria y horario).
 *
 * Solo llena lo que falta, nunca pisa:
 *  - conocimiento: si la organización no tiene ninguna entrada;
 *  - campos: los que falten por clave;
 *  - servicios: los que falten por categoría + nombre;
 *  - respuestas rápidas: las que falten por atajo;
 *  - agenda: si nunca se guardó (después manda Ajustes → Agenda);
 *  - días cerrados: un bloqueo por fecha, los que no se hayan puesto antes.
 *
 * Al subir `revision` en el archivo, el siguiente arranque REEMPLAZA una
 * vez el agente (nombre, tono, saludo, instrucciones, escalado), todo el
 * conocimiento y la agenda (horario, duración, inicio, aviso, días) con los
 * del archivo, y también el nombre del negocio (`organizacion`) y el de la
 * marca (`marca.nombre`): así un cambio del prompt o del nombre llega con
 * solo desplegar.
 *
 * Y cada cosa se siembra UNA sola vez: lo sembrado queda anotado en
 * `organization.metadata.instancia`, así que lo que el dueño borre o
 * renombre en la app no reaparece en el siguiente arranque. Lo que se añada
 * después al archivo sí se siembra.
 *
 * Re-ejecutable en cada arranque. El núcleo opera sobre un puerto para
 * probarlo sin base.
 */

/** Lo que la semilla ya sembró alguna vez (llaves del archivo). */
export type RegistroInstancia = {
  kb: boolean;
  campos: string[];
  servicios: string[];
  atajos: string[];
  /** Fechas cerradas ya bloqueadas: si el dueño quita el bloqueo, no vuelve. */
  diasCerrados?: string[];
  /** La `revision` del archivo ya aplicada (1 si nunca se dijo). */
  revision?: number;
};

export interface PuertoInstancia {
  registro(orgId: string): Promise<RegistroInstancia | null>;
  guardarRegistro(orgId: string, registro: RegistroInstancia): Promise<void>;
  contarKb(orgId: string): Promise<number>;
  /** Borra todo el conocimiento y deja solo estas entradas (en una transacción). */
  reemplazarKb(orgId: string, entradas: EntradaKb[]): Promise<void>;
  /** Reemplaza los textos del agente (nombre, tono, saludo, instrucciones, escalado). */
  reemplazarAgente(orgId: string, agente: NonNullable<ConfigInstancia["agente"]>): Promise<boolean>;
  crearKb(orgId: string, entradas: EntradaKb[]): Promise<void>;
  clavesDeCampos(orgId: string): Promise<string[]>;
  crearCampos(orgId: string, campos: (CampoSemilla & { position: number })[]): Promise<void>;
  servicios(orgId: string): Promise<{ category: string; name: string }[]>;
  crearServicios(orgId: string, servicios: (ServicioSemilla & { currency: string; position: number })[]): Promise<void>;
  atajos(orgId: string): Promise<string[]>;
  crearRespuestas(orgId: string, respuestas: { atajo: string; texto: string }[]): Promise<void>;
  tieneAgenda(orgId: string): Promise<boolean>;
  /** Pone la agenda del archivo (crea la fila si no existe). */
  reemplazarAgenda(orgId: string, agenda: AgendaSemilla): Promise<void>;
  crearAgenda(orgId: string, agenda: AgendaSemilla): Promise<void>;
  /** Bloquea estas fechas en la agenda; devuelve cuántas bloqueó. */
  cerrarDias(orgId: string, fechas: string[]): Promise<number>;
  /** Pone el nombre del negocio y/o el de la marca (lo demás de la marca se queda). */
  renombrar(orgId: string, nombres: { organizacion?: string; marca?: string }): Promise<void>;
}

export type ResultadoInstancia = {
  conocimiento: number | "existente";
  campos: number;
  servicios: number;
  respuestasRapidas: number;
  agenda: "creada" | "existente" | "omitida";
  /** Fechas bloqueadas en este arranque; ausente si no había nuevas. */
  diasCerrados?: number;
  /** Revisión nueva aplicada: instrucciones y conocimiento reemplazados. */
  revision?: number;
};

export async function sembrarInstancia(
  puerto: PuertoInstancia,
  orgId: string,
  cfg: ConfigInstancia,
  monedaPorDefecto: string
): Promise<ResultadoInstancia> {
  const r = {} as ResultadoInstancia;
  const previo = await puerto.registro(orgId);
  const yaSembrado = {
    campos: new Set(previo?.campos ?? []),
    servicios: new Set(previo?.servicios ?? []),
    atajos: new Set(previo?.atajos ?? []),
  };

  const revision = cfg.revision ?? 1;
  const reaplicar = revision > (previo?.revision ?? 1);

  if (reaplicar) {
    if (cfg.agente) await puerto.reemplazarAgente(orgId, cfg.agente);
    const nombres = {
      ...(cfg.organizacion ? { organizacion: cfg.organizacion } : {}),
      ...(cfg.marca?.name ? { marca: cfg.marca.name } : {}),
    };
    if (Object.keys(nombres).length) await puerto.renombrar(orgId, nombres);
    r.revision = revision;
  }

  if (cfg.conocimiento.length === 0) {
    r.conocimiento = 0;
  } else if (reaplicar) {
    await puerto.reemplazarKb(orgId, cfg.conocimiento);
    r.conocimiento = cfg.conocimiento.length;
  } else if (previo?.kb || (await puerto.contarKb(orgId)) > 0) {
    r.conocimiento = "existente";
  } else {
    await puerto.crearKb(orgId, cfg.conocimiento);
    r.conocimiento = cfg.conocimiento.length;
  }

  const claves = new Set(await puerto.clavesDeCampos(orgId));
  const camposNuevos = cfg.campos
    .map((c, position) => ({ ...c, position }))
    .filter((c) => !claves.has(c.key) && !yaSembrado.campos.has(c.key));
  if (camposNuevos.length) await puerto.crearCampos(orgId, camposNuevos);
  r.campos = camposNuevos.length;

  const actuales = await puerto.servicios(orgId);
  const ya = new Set(actuales.map(llaveServicio));
  const serviciosNuevos = cfg.servicios
    .filter((s) => !ya.has(llaveServicio(s)) && !yaSembrado.servicios.has(llaveServicio(s)))
    .map((s, i) => ({ ...s, currency: s.currency ?? monedaPorDefecto, position: actuales.length + i }));
  if (serviciosNuevos.length) await puerto.crearServicios(orgId, serviciosNuevos);
  r.servicios = serviciosNuevos.length;

  const atajos = new Set(await puerto.atajos(orgId));
  const respuestasNuevas = cfg.respuestasRapidas.filter(
    (q) => !atajos.has(q.atajo) && !yaSembrado.atajos.has(q.atajo)
  );
  if (respuestasNuevas.length) await puerto.crearRespuestas(orgId, respuestasNuevas);
  r.respuestasRapidas = respuestasNuevas.length;

  if (!cfg.agenda) {
    r.agenda = "omitida";
  } else if (reaplicar) {
    await puerto.reemplazarAgenda(orgId, cfg.agenda);
    r.agenda = "creada";
  } else if (await puerto.tieneAgenda(orgId)) {
    r.agenda = "existente";
  } else {
    await puerto.crearAgenda(orgId, cfg.agenda);
    r.agenda = "creada";
  }

  // Después de la agenda: el bloqueo cubre el horario que quedó vigente.
  const cerradosYa = new Set(previo?.diasCerrados ?? []);
  const cerradosNuevos = [...new Set(cfg.diasCerrados ?? [])].filter((d) => !cerradosYa.has(d));
  if (cerradosNuevos.length) r.diasCerrados = await puerto.cerrarDias(orgId, cerradosNuevos);

  const union = (a: Set<string>, b: string[]) => [...new Set([...a, ...b])];
  await puerto.guardarRegistro(orgId, {
    kb: Boolean(previo?.kb) || cfg.conocimiento.length > 0,
    campos: union(yaSembrado.campos, cfg.campos.map((c) => c.key)),
    servicios: union(yaSembrado.servicios, cfg.servicios.map(llaveServicio)),
    atajos: union(yaSembrado.atajos, cfg.respuestasRapidas.map((q) => q.atajo)),
    diasCerrados: union(cerradosYa, cerradosNuevos),
    revision: Math.max(revision, previo?.revision ?? 1),
  });
  return r;
}

/**
 * PURA: el bloqueo que tapa un día entero, de la primera apertura al último
 * cierre. `null` si ese día de la semana no se abre: no hay nada que tapar.
 */
export function bloqueoDelDia(
  fecha: string,
  horario: Partial<Record<string, Interval[]>>,
  timezone: string
): { inicio: Date; minutos: number } | null {
  const dia = weekdayKeyOf(fecha, timezone);
  const tramos = (dia && horario[dia]) || [];
  if (!tramos.length) return null;
  const abre = tramos.map((t) => t.start).sort()[0]!;
  const cierra = tramos.map((t) => t.end).sort().at(-1)!;
  const inicio = zonedWallClockToUtc(fecha, abre, timezone);
  const fin = zonedWallClockToUtc(fecha, cierra, timezone);
  if (!inicio || !fin) return null;
  return { inicio, minutos: Math.round((fin.getTime() - inicio.getTime()) / 60_000) };
}

/* ---------------- Implementación con Drizzle ---------------- */

type Db = PostgresJsDatabase<typeof schema>;

/** L-V 09:00-18:00: el mismo horario por defecto de la agenda. */
const HORARIO_POR_DEFECTO = {
  mon: [{ start: "09:00", end: "18:00" }],
  tue: [{ start: "09:00", end: "18:00" }],
  wed: [{ start: "09:00", end: "18:00" }],
  thu: [{ start: "09:00", end: "18:00" }],
  fri: [{ start: "09:00", end: "18:00" }],
};

async function metadataDe(db: Db, orgId: string): Promise<Record<string, unknown>> {
  const [o] = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, orgId))
    .limit(1);
  try {
    const m = JSON.parse(o?.metadata ?? "{}") as unknown;
    return typeof m === "object" && m !== null ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const listaDeTexto = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function puertoInstanciaDrizzle(db: Db): PuertoInstancia {
  return {
    async registro(orgId) {
      const r = (await metadataDe(db, orgId)).instancia;
      if (typeof r !== "object" || r === null) return null;
      const v = r as Record<string, unknown>;
      return {
        kb: v.kb === true,
        ...(typeof v.revision === "number" ? { revision: v.revision } : {}),
        campos: listaDeTexto(v.campos),
        servicios: listaDeTexto(v.servicios),
        atajos: listaDeTexto(v.atajos),
        diasCerrados: listaDeTexto(v.diasCerrados),
      };
    },
    async guardarRegistro(orgId, registro) {
      const meta = await metadataDe(db, orgId);
      meta.instancia = registro;
      await db
        .update(schema.organization)
        .set({ metadata: JSON.stringify(meta) })
        .where(eq(schema.organization.id, orgId));
    },
    async contarKb(orgId) {
      const [c] = await db.select({ n: count() }).from(schema.kbEntry).where(eq(schema.kbEntry.organizationId, orgId));
      return c?.n ?? 0;
    },
    async reemplazarKb(orgId, entradas) {
      await db.transaction(async (tx) => {
        await tx.delete(schema.kbEntry).where(eq(schema.kbEntry.organizationId, orgId));
        await tx
          .insert(schema.kbEntry)
          .values(entradas.map((e) => ({ id: newId("kbEntry"), organizationId: orgId, ...e })));
      });
    },
    async reemplazarAgente(orgId, a) {
      const filas = await db
        .update(schema.agentProfile)
        .set({
          name: a.name,
          tone: a.tone,
          greeting: a.greeting,
          instructions: a.instructions,
          escalationRules: a.escalationRules,
          reactivateAfterHours: a.reactivateAfterHours,
          ...(a.followUpTimes !== undefined ? { followUpTimes: a.followUpTimes } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.agentProfile.organizationId, orgId))
        .returning({ id: schema.agentProfile.id });
      return filas.length > 0;
    },
    async crearKb(orgId, entradas) {
      await db.insert(schema.kbEntry).values(
        entradas.map((e) => ({ id: newId("kbEntry"), organizationId: orgId, ...e }))
      );
    },
    async clavesDeCampos(orgId) {
      const filas = await db
        .select({ key: schema.customField.key })
        .from(schema.customField)
        .where(eq(schema.customField.organizationId, orgId));
      return filas.map((f) => f.key);
    },
    async crearCampos(orgId, campos) {
      await db.insert(schema.customField).values(
        campos.map((c) => ({
          id: newId("customField"),
          organizationId: orgId,
          targetEntity: "contact" as const,
          key: c.key,
          label: c.label,
          fieldType: c.fieldType,
          options: c.options,
          required: c.required,
          position: c.position,
        }))
      );
    },
    async servicios(orgId) {
      return db
        .select({ category: schema.serviceItem.category, name: schema.serviceItem.name })
        .from(schema.serviceItem)
        .where(eq(schema.serviceItem.organizationId, orgId));
    },
    async crearServicios(orgId, servicios) {
      await db.insert(schema.serviceItem).values(
        servicios.map((s) => ({
          id: newId("serviceItem"),
          organizationId: orgId,
          category: s.category,
          name: s.name,
          description: s.description ?? null,
          specifications: s.specifications ?? null,
          pricingType: s.pricingType,
          priceCents: s.pricingType === "quote_required" ? null : (s.priceCents ?? null),
          currency: s.currency,
          unitLabel: s.unitLabel ?? null,
          deliveryTime: s.deliveryTime ?? null,
          isActive: true,
          position: s.position,
        }))
      );
    },
    async atajos(orgId) {
      const filas = await db
        .select({ atajo: schema.quickReply.atajo })
        .from(schema.quickReply)
        .where(eq(schema.quickReply.organizationId, orgId));
      return filas.map((f) => f.atajo);
    },
    async crearRespuestas(orgId, respuestas) {
      await db.insert(schema.quickReply).values(
        respuestas.map((q) => ({ id: newId("quickReply"), organizationId: orgId, atajo: q.atajo, texto: q.texto }))
      );
    },
    async tieneAgenda(orgId) {
      const [c] = await db
        .select({ n: count() })
        .from(schema.calendarSettings)
        .where(eq(schema.calendarSettings.organizationId, orgId));
      return (c?.n ?? 0) > 0;
    },
    async reemplazarAgenda(orgId, a) {
      const valores = {
        weeklyHours: a.weeklyHours ?? HORARIO_POR_DEFECTO,
        ...(a.slotMinutes ? { slotMinutes: a.slotMinutes } : {}),
        startEveryMinutes: a.startEveryMinutes ?? null,
        ...(a.minNoticeHours !== undefined ? { minNoticeHours: a.minNoticeHours } : {}),
        ...(a.maxDaysAhead ? { maxDaysAhead: a.maxDaysAhead } : {}),
        ...(a.timezone ? { timezone: a.timezone } : {}),
      };
      await db
        .insert(schema.calendarSettings)
        .values({ id: newId("calendarSettings"), organizationId: orgId, ...valores })
        .onConflictDoUpdate({
          target: schema.calendarSettings.organizationId,
          set: { ...valores, updatedAt: new Date() },
        });
    },
    async cerrarDias(orgId, fechas) {
      const [a] = await db
        .select({ weeklyHours: schema.calendarSettings.weeklyHours, timezone: schema.calendarSettings.timezone })
        .from(schema.calendarSettings)
        .where(eq(schema.calendarSettings.organizationId, orgId))
        .limit(1);
      if (!a) return 0;
      const hoy = dayIsoInTz(new Date(), a.timezone);
      let n = 0;
      for (const fecha of fechas) {
        const b = fecha < hoy ? null : bloqueoDelDia(fecha, a.weeklyHours as Partial<Record<string, Interval[]>>, a.timezone);
        if (!b) continue;
        // Si ya hay una cita justo a la apertura, el índice único rechaza el
        // bloqueo: entra un minuto después (esa primera hora ya está ocupada).
        for (const corre of [0, 1]) {
          const filas = await db
            .insert(schema.booking)
            .values({
              id: newId("booking"),
              organizationId: orgId,
              kind: "block",
              source: "manual",
              scheduledAt: new Date(b.inicio.getTime() + corre * 60_000),
              durationMinutes: b.minutos - corre,
              notes: "Cerrado (feriado)",
            })
            .onConflictDoNothing()
            .returning({ id: schema.booking.id });
          if (filas.length) {
            n++;
            break;
          }
        }
      }
      return n;
    },
    async renombrar(orgId, nombres) {
      const meta = await metadataDe(db, orgId);
      if (nombres.marca) {
        const previa = typeof meta.branding === "object" && meta.branding !== null ? meta.branding : {};
        meta.branding = { ...previa, name: nombres.marca };
      }
      await db
        .update(schema.organization)
        .set({ ...(nombres.organizacion ? { name: nombres.organizacion } : {}), metadata: JSON.stringify(meta) })
        .where(eq(schema.organization.id, orgId));
    },
    async crearAgenda(orgId, a) {
      await db.insert(schema.calendarSettings).values({
        id: newId("calendarSettings"),
        organizationId: orgId,
        weeklyHours: a.weeklyHours ?? HORARIO_POR_DEFECTO,
        ...(a.slotMinutes ? { slotMinutes: a.slotMinutes } : {}),
        ...(a.startEveryMinutes ? { startEveryMinutes: a.startEveryMinutes } : {}),
        ...(a.minNoticeHours !== undefined ? { minNoticeHours: a.minNoticeHours } : {}),
        ...(a.maxDaysAhead ? { maxDaysAhead: a.maxDaysAhead } : {}),
        ...(a.timezone ? { timezone: a.timezone } : {}),
      });
    },
  };
}
