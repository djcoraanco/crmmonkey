import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isMockEnabled } from "@/lib/env";
import { publish } from "@/server/events/bus";
import { despachoActivo } from "@/server/brains/config";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import { turnoPorDespacho } from "@/server/lab/runner";

/**
 * «Simular cliente» del compositor de la Bandeja.
 *
 * Escribe un mensaje ENTRANTE como si lo hubiera mandado el cliente, para
 * probar al agente desde la propia Bandeja. Dos reglas de seguridad, las
 * mismas del Laboratorio:
 *
 * 1. En una conversación de prueba (`is_test`) siempre se puede: el mensaje se
 *    guarda y, con cerebro conectado, se le despacha; su respuesta nunca toca
 *    la API real (el sender lanza en `is_test`).
 * 2. En una conversación REAL solo con el entorno de pruebas encendido
 *    (`WA_MOCK_ENABLED`, nunca en producción): ahí entra por la ingesta normal
 *    y el cerebro contesta contra el mock. En producción se rechaza con
 *    `solo_pruebas`: un mensaje inventado despertaría al cerebro, que le
 *    contestaría por WhatsApp a un cliente real algo que nunca preguntó, y
 *    abriría una ventana de 24 h que Meta no reconoce.
 */

export class SimulacionError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

/** ¿Se puede simular en esta conversación? Pura. */
export function puedeSimular(conv: { isTest: boolean }, mocks: boolean): boolean {
  return conv.isTest || mocks;
}

export async function simularEntrante(input: {
  organizationId: string;
  conversationId: string;
  text: string;
}): Promise<{ messageId: string | null; despachado: boolean }> {
  const db = getDb();
  const [fila] = await db
    .select({ conversation: schema.conversation, contact: schema.contact })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(
      scoped(
        schema.conversation.organizationId,
        input.organizationId,
        eq(schema.conversation.id, input.conversationId)
      )
    )
    .limit(1);
  if (!fila) throw new SimulacionError(404, "not_found", "Conversación no encontrada");
  const { conversation, contact } = fila;

  if (!puedeSimular(conversation, isMockEnabled())) {
    throw new SimulacionError(
      409,
      "solo_pruebas",
      "Simular al cliente solo se permite en conversaciones de prueba o con el entorno de pruebas (mocks): en una conversación real, el agente le contestaría al cliente de verdad."
    );
  }

  if (!conversation.isTest) {
    // Entorno de pruebas: la ingesta de siempre (despacho incluido).
    await ingestInboundMessage({
      organizationId: input.organizationId,
      identity: {
        identity: contact.waIdentity,
        channel: contact.channel,
        phone: contact.phone,
        waUserId: contact.waUserId,
        profileName: null,
      },
      waMessageId: `sim_${newId("message")}`,
      type: "text",
      text: input.text,
      timestamp: String(Math.floor(Date.now() / 1000)),
    });
    return { messageId: null, despachado: despachoActivo() };
  }

  // Conversación de prueba: como una línea del Laboratorio.
  const now = new Date();
  const messageId = newId("message");
  await db.insert(schema.message).values({
    id: messageId,
    organizationId: input.organizationId,
    conversationId: conversation.id,
    direction: "in",
    type: "text",
    text: input.text,
    status: "delivered",
    waTimestamp: now,
  });
  await db
    .update(schema.conversation)
    .set({ lastInboundAt: now, lastMessageAt: now, updatedAt: now })
    .where(eq(schema.conversation.id, conversation.id));
  publish(input.organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });

  const despachar = despachoActivo() && conversation.aiEnabled && !conversation.handoffAt;
  if (despachar) {
    void turnoPorDespacho(input.organizationId, conversation.id, messageId, now).catch(() => {});
  }
  return { messageId, despachado: despachar };
}
