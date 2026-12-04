import { gzipSync } from "node:zlib";
import { eq, getTableColumns, getTableName, isTable, type Table } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Ajustes → Respaldos: una copia de seguridad de TODO lo de la
 * organización, comprimida en `.json.gz`.
 *
 * Qué entra: cada tabla de dominio que tenga `organization_id` (filtrada con
 * `scoped()`, nunca la de otra organización) más la fila de la organización.
 * Los secretos viajan tal como están en la base: CIFRADOS (AES-256-GCM, sin la
 * `ENCRYPTION_KEY` no se leen). Las sesiones, cuentas y verificaciones de
 * Better Auth no entran: no son de la organización y no sirven para restaurar.
 *
 * Los archivos subidos (adjuntos, logo) viven en el volumen `/data`: este
 * respaldo es de la base; el volumen se respalda aparte (ver DEPLOY.md).
 */

export const BACKUP_FORMAT = "crm-backup";
export const BACKUP_VERSION = 1;

/** Tablas con `organizationId`, en orden alfabético (puro: se prueba sin BD). */
export function tablasDeLaOrganizacion(
  mod: Record<string, unknown> = schema as unknown as Record<string, unknown>
): { nombre: string; tabla: PgTable; columna: PgColumn }[] {
  const out: { nombre: string; tabla: PgTable; columna: PgColumn }[] = [];
  for (const valor of Object.values(mod)) {
    if (!isTable(valor)) continue;
    const columnas = getTableColumns(valor as Table) as Record<string, PgColumn>;
    const columna = columnas.organizationId;
    if (!columna) continue;
    out.push({ nombre: getTableName(valor as Table), tabla: valor as PgTable, columna });
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export type Respaldo = {
  format: typeof BACKUP_FORMAT;
  version: number;
  generatedAt: string;
  organizationId: string;
  counts: Record<string, number>;
  tables: Record<string, unknown[]>;
};

export async function armarRespaldo(organizationId: string): Promise<Respaldo> {
  const db = getDb();
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};

  tables.organization = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId));
  counts.organization = tables.organization.length;

  for (const { nombre, tabla, columna } of tablasDeLaOrganizacion()) {
    const filas = await db.select().from(tabla).where(scoped(columna, organizationId));
    tables[nombre] = filas;
    counts[nombre] = filas.length;
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    generatedAt: new Date().toISOString(),
    organizationId,
    counts,
    tables,
  };
}

/** JSON → gzip. Las fechas salen en ISO-8601 (UTC). */
export function comprimirRespaldo(respaldo: Respaldo): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(respaldo), "utf8"), { level: 9 });
}

/** `mi-crm-respaldo-2026-12-04-1530.json.gz` (marca neutral, sin producto). */
export function nombreDelRespaldo(fecha = new Date(), prefijo = "crm"): string {
  const iso = fecha.toISOString();
  const limpio = prefijo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "crm";
  return `${limpio}-respaldo-${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}.json.gz`;
}
