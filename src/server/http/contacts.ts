import { conSesion } from "@/server/http/compartido";
import { and, desc, eq, inArray, max, or, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeMx } from "@/lib/meta/client";
import { digitsOnly, normalizeText } from "@/lib/search";
import { serializeContact } from "@/server/contacts";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { CHANNEL_VALUES, tagsSchema } from "@/lib/contact-extras";
import { customValuesSchema, validarValores } from "@/lib/custom-fields";
import {
  CustomFieldError,
  guardarValoresDeContacto,
  listarCampos,
  valoresDeContactos,
} from "@/server/custom-fields";


/**
 * Búsqueda tolerante en SQL, espejo de `matchesQuery` del cliente:
 * - nombre sin acentos ni mayúsculas (`translate`, sin depender de la
 *   extensión `unaccent`, que exigiría privilegios en la BD);
 * - teléfono por DÍGITOS, para poder teclearlo como se ve ("+52 555 000…").
 */
const UNACCENT_FROM = "áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ";
const UNACCENT_TO = "aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC";

export const GET = conSesion(async (session, req: Request) => {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const stage = url.searchParams.get("stage")?.trim();
  const includeArchived = url.searchParams.get("archived") === "true";
  // filtro por canal (whatsapp, instagram, messenger, tiktok).
  const channelParam = url.searchParams.get("channel")?.trim();
  const channel = (CHANNEL_VALUES as readonly string[]).includes(channelParam ?? "")
    ? (channelParam as (typeof CHANNEL_VALUES)[number])
    : undefined;

  const db = getDb();

  // Etapa de cada contacto en una consulta aparte: una subconsulta
  // correlacionada aquí choca con el `id` de `lead` ("column reference id is
  // ambiguous"), y un join duplicaría contactos con más de un lead.
  const leadStages = await db
    .select({
      contactId: schema.lead.contactId,
      stageName: schema.pipelineStage.name,
      priority: schema.lead.priority,
      amountCents: schema.lead.amountCents,
      currency: schema.lead.currency,
    })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      eq(schema.pipelineStage.id, schema.lead.stageId)
    )
    .where(scoped(schema.lead.organizationId, session.organizationId));
  const stageByContact = new Map(
    leadStages.map((r) => [r.contactId, r.stageName])
  );
  const priorityByContact = new Map(
    leadStages.map((r) => [r.contactId, r.priority])
  );
  const amountByContact = new Map(
    leadStages.map((r) => [r.contactId, { amountCents: r.amountCents, currency: r.currency }])
  );

  const qDigits = q ? digitsOnly(q) : "";
  // El patrón viaja normalizado igual que la columna, y con los comodines de
  // LIKE escapados para que un "%" tecleado no liste todo.
  const qLike = q ? normalizeText(q).replace(/[\\%_]/g, "\\$&") : "";
  const search =
    q && q.length > 0
      ? or(
          sql`lower(translate(${schema.contact.name}, ${UNACCENT_FROM}, ${UNACCENT_TO}))
              like ${`%${qLike}%`}`,
          // Un dígito suelto barrería el directorio entero: mínimo 3.
          qDigits.length >= 3
            ? sql`regexp_replace(coalesce(${schema.contact.phone}, ''), '\\D', '', 'g')
                  like ${`%${qDigits}%`}`
            : undefined
        )
      : undefined;

  // El filtro de etapa se aplica ANTES del límite: si no, un contacto de la
  // etapa buscada podría quedar fuera por el corte de 200.
  const stageContactIds = stage
    ? leadStages.filter((r) => r.stageName === stage).map((r) => r.contactId)
    : null;
  if (stageContactIds?.length === 0) return Response.json({ contacts: [] });

  const rows = await db
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        search,
        stageContactIds ? inArray(schema.contact.id, stageContactIds) : undefined,
        channel ? eq(schema.contact.channel, channel) : undefined
      )
    )
    .orderBy(desc(schema.contact.updatedAt))
    .limit(200);

  const visibles = rows.filter((c) => includeArchived || !c.archivedAt);
  const ids = visibles.map((c) => c.id);

  // último mensaje (fuera del Laboratorio) y campos personalizados,
  // para la lista y sus exportaciones a Excel y PDF.
  const ultimos =
    ids.length > 0
      ? await db
          .select({
            contactId: schema.conversation.contactId,
            last: max(schema.conversation.lastMessageAt),
          })
          .from(schema.conversation)
          .where(
            scoped(
              schema.conversation.organizationId,
              session.organizationId,
              and(
                inArray(schema.conversation.contactId, ids),
                eq(schema.conversation.isTest, false)
              )
            )
          )
          .groupBy(schema.conversation.contactId)
      : [];
  const ultimoPorContacto = new Map(ultimos.map((u) => [u.contactId, u.last]));
  const valores = await valoresDeContactos(session.organizationId, ids);

  const contacts = visibles.map((c) => {
    const monto = amountByContact.get(c.id);
    return {
      ...serializeContact(
        c,
        stageByContact.get(c.id) ?? null,
        priorityByContact.get(c.id) ?? null
      ),
      amountCents: monto?.amountCents ?? null,
      currency: monto?.currency ?? null,
      lastMessageAt: ultimoPorContacto.get(c.id)?.toISOString() ?? null,
      customFields: valores.get(c.id) ?? {},
    };
  });
  return Response.json({ contacts });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /**
   * EXIGE código de país. Un número local crearía un contacto que jamás casaría
   * con los mensajes entrantes —Meta siempre manda la identidad completa— y el
   * dueño acabaría con dos fichas de la misma persona. No se asume un país:
   * diez dígitos son válidos en varios, y asumir mal produce un número
   * silenciosamente equivocado.
   */
  phone: z
    .string()
    .trim()
    .regex(/^\d{7,15}$/, "Teléfono en dígitos, con código de país (ej. 5215512345678)"),
  notes: z.string().max(4000).optional(),
  source: z.enum(["anuncio", "organico", "referido", "conocido", "otro"]).optional(),
  /** Etapa inicial del lead; si no viene, la primera abierta del tablero. */
  stageId: z.string().min(1).optional(),
  /** etiquetas y campos personalizados `{ [key]: valor }`. */
  tags: tagsSchema.optional(),
  customFields: customValuesSchema.optional(),
});

export const POST = conSesion(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  // los campos personalizados se validan ANTES de crear nada: un
  // obligatorio vacío no deja un contacto a medias.
  const campos = await listarCampos(session.organizationId);
  const validacion = validarValores(campos, body.data.customFields ?? {}, true);
  if (!validacion.ok) {
    return apiError(422, "invalid_custom_fields", validacion.errors.join("; "));
  }

  const db = getDb();
  // 003: la identidad WhatsApp se deriva del teléfono normalizado.
  const phone = normalizeMx(body.data.phone);
  const inserted = await db
    .insert(schema.contact)
    .values({
      id: newId("contact"),
      organizationId: session.organizationId,
      name: body.data.name,
      phone,
      waIdentity: phone,
      notes: body.data.notes ?? null,
      source: body.data.source ?? null,
      tags: body.data.tags ?? [],
    })
    // El canal entra en el target porque entra en el índice único desde 014
    // (`contact_org_channel_identity_uq`). Postgres exige que el ON CONFLICT
    // nombre EXACTAMENTE las columnas de un índice existente: sin `channel`,
    // el alta manual falla con "no unique or exclusion constraint matching".
    .onConflictDoNothing({
      target: [
        schema.contact.organizationId,
        schema.contact.channel,
        schema.contact.waIdentity,
      ],
    })
    .returning();
  if (!inserted[0]) {
    return apiError(409, "duplicate", "Ya existe un contacto con ese teléfono");
  }

  // Y su lead: un contacto sin lead es invisible en el Pipeline, que es la
  // pantalla donde se trabaja el embudo. Dar de alta a alguien y no verlo ahí
  // es la mitad de la función.
  const lead = await createLeadForContact({
    organizationId: session.organizationId,
    contactId: inserted[0].id,
    stageId: body.data.stageId,
    source: "dueno",
    actorUserId: session.userId,
  });
  if (!lead) {
    return apiError(
      422,
      "no_stage",
      "El tablero no tiene etapas abiertas donde colocar al prospecto"
    );
  }

  let customFields: Record<string, unknown> = {};
  if (Object.keys(validacion.values).length > 0) {
    try {
      customFields = await guardarValoresDeContacto(
        session.organizationId,
        inserted[0].id,
        validacion.values
      );
    } catch (err) {
      if (err instanceof CustomFieldError) return apiError(err.status, err.code, err.message);
      throw err;
    }
  }

  return Response.json(
    { contact: { ...serializeContact(inserted[0]), customFields }, lead: { id: lead.id } },
    { status: 201 }
  );
});
