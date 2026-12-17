import { asc, eq, gt, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { armarRecordatorio, type RecordatorioDeCita } from "@/lib/recordatorio-cita";
import { getSettings } from "@/server/agenda/settings";
import { valoresDeContactos } from "@/server/custom-fields";

/**
 * 081 — Citas a las que falta recordarles: activas, reales, de aquí a `horas`.
 *
 * `reminded_for` guarda la HORA que ya se recordó, no un sí/no: si la cita se
 * mueve, deja de coincidir y vuelve a estar pendiente sola.
 */
export async function citasPorRecordar(
  organizationId: string,
  horas: number,
  now = new Date()
): Promise<RecordatorioDeCita[]> {
  const b = schema.booking;
  const { timezone } = await getSettings(organizationId);
  const filas = await getDb()
    .select({
      bookingId: b.id,
      scheduledAt: b.scheduledAt,
      contactId: schema.contact.id,
      nombre: schema.contact.name,
      phone: schema.contact.phone,
    })
    .from(b)
    .innerJoin(schema.contact, eq(b.contactId, schema.contact.id))
    .where(
      scoped(
        b.organizationId,
        organizationId,
        eq(b.kind, "session"),
        eq(b.status, "agendada"),
        eq(b.isTest, false),
        gt(b.scheduledAt, now),
        lte(b.scheduledAt, new Date(now.getTime() + horas * 3_600_000)),
        sql`${b.remindedFor} is distinct from ${b.scheduledAt}`
      )
    )
    .orderBy(asc(b.scheduledAt))
    .limit(200);
  const valores = await valoresDeContactos(organizationId, [...new Set(filas.map((f) => f.contactId))]);
  return filas.map((f) =>
    armarRecordatorio({ ...f, valores: valores.get(f.contactId) ?? {}, timezone, now })
  );
}

/** Anota que se recordó la cita a ESA hora. `false` si no existe o ya se movió. */
export async function marcarRecordada(
  organizationId: string,
  bookingId: string,
  startUtc: Date
): Promise<boolean> {
  const b = schema.booking;
  const filas = await getDb()
    .update(b)
    .set({ remindedFor: startUtc })
    .where(scoped(b.organizationId, organizationId, eq(b.id, bookingId), eq(b.scheduledAt, startUtc)))
    .returning({ id: b.id });
  return filas.length > 0;
}
