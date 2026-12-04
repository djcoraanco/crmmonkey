import { and, asc, eq, inArray, max } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  CATALOGO_EJEMPLO,
  semillasFaltantes,
  serviciosParaBot,
  type BotService,
  type ServiceDto,
  type ServiceInput,
  type servicePatchSchema,
} from "@/lib/services";
import type { z } from "zod";

/**
 * El catálogo de servicios en la base. Toda consulta pasa por
 * `scoped()`: el catálogo es de la organización.
 */

export class ServiceError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

type Row = typeof schema.serviceItem.$inferSelect;

export function serializeService(r: Row): ServiceDto {
  return {
    id: r.id,
    category: r.category,
    name: r.name,
    description: r.description,
    specifications: r.specifications,
    pricingType: r.pricingType,
    priceCents: r.priceCents,
    currency: r.currency,
    unitLabel: r.unitLabel,
    deliveryTime: r.deliveryTime,
    isActive: r.isActive,
    position: r.position,
  };
}

export async function listarServicios(
  organizationId: string,
  opts: { soloActivos?: boolean } = {}
): Promise<ServiceDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.serviceItem)
    .where(
      scoped(
        schema.serviceItem.organizationId,
        organizationId,
        opts.soloActivos ? eq(schema.serviceItem.isActive, true) : undefined
      )
    )
    .orderBy(asc(schema.serviceItem.position), asc(schema.serviceItem.name));
  return rows.map(serializeService);
}

/** Los activos, listos para el cerebro (perfil y `/api/bot/services`). */
export async function serviciosDelBot(organizationId: string): Promise<BotService[]> {
  return serviciosParaBot(await listarServicios(organizationId, { soloActivos: true }));
}

async function siguientePosicion(organizationId: string): Promise<number> {
  const [r] = await getDb()
    .select({ p: max(schema.serviceItem.position) })
    .from(schema.serviceItem)
    .where(scoped(schema.serviceItem.organizationId, organizationId));
  return (r?.p ?? -1) + 1;
}

export async function crearServicio(
  organizationId: string,
  input: ServiceInput
): Promise<ServiceDto> {
  const [row] = await getDb()
    .insert(schema.serviceItem)
    .values({
      id: newId("serviceItem"),
      organizationId,
      ...input,
      position: await siguientePosicion(organizationId),
    })
    .returning();
  return serializeService(row!);
}

export async function editarServicio(
  organizationId: string,
  id: string,
  patch: z.output<typeof servicePatchSchema>
): Promise<ServiceDto> {
  const set: Partial<typeof schema.serviceItem.$inferInsert> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (set as Record<string, unknown>)[k] = v;
  }
  // «A cotizar» nunca guarda monto (mismo invariante que el alta).
  if (patch.pricingType === "quote_required") set.priceCents = null;
  const [row] = await getDb()
    .update(schema.serviceItem)
    .set(set)
    .where(
      scoped(schema.serviceItem.organizationId, organizationId, eq(schema.serviceItem.id, id))
    )
    .returning();
  if (!row) throw new ServiceError(404, "not_found", "Servicio no encontrado");
  // Si pasó a «fijo/desde» sin monto, se queda sin precio: el agente lo
  // trata como «a cotizar» (ver `tienePrecio`).
  return serializeService(row);
}

export async function borrarServicio(organizationId: string, id: string): Promise<void> {
  const borrados = await getDb()
    .delete(schema.serviceItem)
    .where(
      scoped(schema.serviceItem.organizationId, organizationId, eq(schema.serviceItem.id, id))
    )
    .returning({ id: schema.serviceItem.id });
  if (borrados.length === 0) throw new ServiceError(404, "not_found", "Servicio no encontrado");
}

/** Reordenar: la posición es el índice en `ids` (los ajenos se ignoran). */
export async function reordenarServicios(organizationId: string, ids: string[]): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const propios = await tx
      .select({ id: schema.serviceItem.id })
      .from(schema.serviceItem)
      .where(
        scoped(schema.serviceItem.organizationId, organizationId, inArray(schema.serviceItem.id, ids))
      );
    const validos = new Set(propios.map((r) => r.id));
    let pos = 0;
    for (const id of ids) {
      if (!validos.has(id)) continue;
      await tx
        .update(schema.serviceItem)
        .set({ position: pos++, updatedAt: new Date() })
        .where(
          and(
            eq(schema.serviceItem.organizationId, organizationId),
            eq(schema.serviceItem.id, id)
          )
        );
    }
  });
}

/**
 * «Cargar catálogo de ejemplo»: idempotente. Inserta solo lo que no
 * existe (misma categoría y nombre) y no toca lo que el dueño ya editó.
 */
export async function cargarCatalogoBase(
  organizationId: string,
  currency = "MXN"
): Promise<{ creados: number; existentes: number }> {
  const actuales = await listarServicios(organizationId);
  const faltan = semillasFaltantes(actuales, CATALOGO_EJEMPLO);
  if (faltan.length > 0) {
    let pos = await siguientePosicion(organizationId);
    await getDb()
      .insert(schema.serviceItem)
      .values(
        faltan.map((s) => ({
          id: newId("serviceItem"),
          organizationId,
          category: s.category,
          name: s.name,
          description: s.description ?? null,
          specifications: s.specifications ?? null,
          pricingType: s.pricingType,
          priceCents: s.pricingType === "quote_required" ? null : (s.priceCents ?? null),
          currency: s.currency ?? currency,
          unitLabel: s.unitLabel ?? null,
          deliveryTime: s.deliveryTime ?? null,
          isActive: true,
          position: pos++,
        }))
      );
  }
  return { creados: faltan.length, existentes: actuales.length };
}
