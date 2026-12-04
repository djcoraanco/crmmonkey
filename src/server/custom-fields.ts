import { asc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  esVacio,
  validarValores,
  type CustomFieldDto,
  type CustomValues,
  type customFieldInputSchema,
  type customFieldPatchSchema,
} from "@/lib/custom-fields";

/**
 * Campos personalizados en la base: definiciones por organización y
 * valores por contacto. Todo por `scoped()`.
 */

export class CustomFieldError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

type Row = typeof schema.customField.$inferSelect;

export function serializeCustomField(r: Row): CustomFieldDto {
  return {
    id: r.id,
    targetEntity: r.targetEntity,
    key: r.key,
    label: r.label,
    fieldType: r.fieldType,
    options: Array.isArray(r.options) ? r.options : [],
    required: r.required,
    position: r.position,
  };
}

export async function listarCampos(organizationId: string): Promise<CustomFieldDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.customField)
    .where(
      scoped(
        schema.customField.organizationId,
        organizationId,
        eq(schema.customField.targetEntity, "contact")
      )
    )
    .orderBy(asc(schema.customField.position), asc(schema.customField.label));
  return rows.map(serializeCustomField);
}

export async function crearCampo(
  organizationId: string,
  input: z.output<typeof customFieldInputSchema>
): Promise<CustomFieldDto> {
  const db = getDb();
  const [pos] = await db
    .select({ p: max(schema.customField.position) })
    .from(schema.customField)
    .where(scoped(schema.customField.organizationId, organizationId));
  const inserted = await db
    .insert(schema.customField)
    .values({
      id: newId("customField"),
      organizationId,
      targetEntity: "contact",
      key: input.key,
      label: input.label,
      fieldType: input.fieldType,
      options: input.options,
      required: input.required,
      position: (pos?.p ?? -1) + 1,
    })
    .onConflictDoNothing({
      target: [
        schema.customField.organizationId,
        schema.customField.targetEntity,
        schema.customField.key,
      ],
    })
    .returning();
  if (!inserted[0]) {
    throw new CustomFieldError(409, "duplicate", `Ya existe un campo con la clave «${input.key}»`);
  }
  return serializeCustomField(inserted[0]);
}

export async function editarCampo(
  organizationId: string,
  id: string,
  patch: z.output<typeof customFieldPatchSchema>
): Promise<CustomFieldDto> {
  const set: Partial<typeof schema.customField.$inferInsert> = { updatedAt: new Date() };
  if (patch.label !== undefined) set.label = patch.label;
  if (patch.options !== undefined) set.options = patch.options;
  if (patch.required !== undefined) set.required = patch.required;
  if (patch.position !== undefined) set.position = patch.position;
  const [row] = await getDb()
    .update(schema.customField)
    .set(set)
    .where(scoped(schema.customField.organizationId, organizationId, eq(schema.customField.id, id)))
    .returning();
  if (!row) throw new CustomFieldError(404, "not_found", "Campo no encontrado");
  return serializeCustomField(row);
}

/** Borra el campo y, por la cascada, todos sus valores. */
export async function borrarCampo(organizationId: string, id: string): Promise<void> {
  const borrados = await getDb()
    .delete(schema.customField)
    .where(scoped(schema.customField.organizationId, organizationId, eq(schema.customField.id, id)))
    .returning({ id: schema.customField.id });
  if (borrados.length === 0) throw new CustomFieldError(404, "not_found", "Campo no encontrado");
}

/** Valores de varios contactos: `{ [contactId]: { [key]: valor } }`. */
export async function valoresDeContactos(
  organizationId: string,
  contactIds: string[]
): Promise<Map<string, CustomValues>> {
  const out = new Map<string, CustomValues>();
  if (contactIds.length === 0) return out;
  const rows = await getDb()
    .select({
      entityId: schema.customFieldValue.entityId,
      key: schema.customField.key,
      value: schema.customFieldValue.value,
    })
    .from(schema.customFieldValue)
    .innerJoin(schema.customField, eq(schema.customField.id, schema.customFieldValue.fieldId))
    .where(
      scoped(
        schema.customFieldValue.organizationId,
        organizationId,
        inArray(schema.customFieldValue.entityId, contactIds)
      )
    );
  for (const r of rows) {
    const m = out.get(r.entityId) ?? {};
    m[r.key] = r.value;
    out.set(r.entityId, m);
  }
  return out;
}

export async function valoresDeContacto(
  organizationId: string,
  contactId: string
): Promise<CustomValues> {
  return (await valoresDeContactos(organizationId, [contactId])).get(contactId) ?? {};
}

/**
 * Guarda un parche de valores de un contacto (solo las claves que vienen; un
 * valor vacío borra). Valida contra las definiciones: lanza 422 con el detalle.
 */
export async function guardarValoresDeContacto(
  organizationId: string,
  contactId: string,
  values: CustomValues,
  opts: { exigirObligatorios?: boolean } = {}
): Promise<CustomValues> {
  const fields = await listarCampos(organizationId);
  const v = validarValores(fields, values, opts.exigirObligatorios ?? false);
  if (!v.ok) throw new CustomFieldError(422, "invalid_custom_fields", v.errors.join("; "));
  const porClave = new Map(fields.map((f) => [f.key, f]));
  const db = getDb();
  for (const [key, value] of Object.entries(v.values)) {
    const field = porClave.get(key)!;
    if (esVacio(value)) {
      await db
        .delete(schema.customFieldValue)
        .where(
          scoped(
            schema.customFieldValue.organizationId,
            organizationId,
            eq(schema.customFieldValue.fieldId, field.id),
            eq(schema.customFieldValue.entityId, contactId)
          )
        );
      continue;
    }
    await db
      .insert(schema.customFieldValue)
      .values({
        id: newId("customFieldValue"),
        organizationId,
        fieldId: field.id,
        entityId: contactId,
        value,
      })
      .onConflictDoUpdate({
        target: [schema.customFieldValue.fieldId, schema.customFieldValue.entityId],
        set: { value, updatedAt: new Date() },
      });
  }
  return valoresDeContacto(organizationId, contactId);
}
