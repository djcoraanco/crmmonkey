import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { esSeguimiento, siguienteSalida } from "@/lib/recordatorios";
import { businessTimezone } from "@/server/analytics/period";

/**
 * 080 — Si lo que el cerebro quiere mandar es un recordatorio y no es hora de
 * recordatorios, se guarda para la siguiente hora permitida y devuelve
 * cuándo saldrá. `null` = que salga ya (es una respuesta, no hay horario, o
 * es hora).
 *
 * Uno pendiente por conversación: un recordatorio nuevo reemplaza al
 * anterior, para que el cliente no reciba dos seguidos a las 8:00.
 */
export async function retenerSiFueraDeHora(input: {
  organizationId: string;
  conversationId: string;
  texto: string;
  ultimoEntrante: Date | null;
  now?: Date;
}): Promise<{ id: string; sendAt: Date } | null> {
  const now = input.now ?? new Date();
  if (!esSeguimiento(input.ultimoEntrante, now)) return null;

  const db = getDb();
  const [perfil] = await db
    .select({ horas: schema.agentProfile.followUpTimes })
    .from(schema.agentProfile)
    .where(scoped(schema.agentProfile.organizationId, input.organizationId))
    .limit(1);
  if (!perfil?.horas?.length) return null;

  const sendAt = siguienteSalida(now, perfil.horas, await businessTimezone(input.organizationId));
  if (!sendAt) return null;

  const id = newId("heldFollowUp");
  await db.transaction(async (tx) => {
    await tx
      .update(schema.heldFollowUp)
      .set({ status: "descartado", motivo: "reemplazado", updatedAt: now })
      .where(
        scoped(
          schema.heldFollowUp.organizationId,
          input.organizationId,
          and(
            eq(schema.heldFollowUp.conversationId, input.conversationId),
            eq(schema.heldFollowUp.status, "pendiente")
          )
        )
      );
    await tx.insert(schema.heldFollowUp).values({
      id,
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      texto: input.texto,
      sendAt,
    });
  });
  return { id, sendAt };
}
