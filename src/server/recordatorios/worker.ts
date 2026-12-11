import { and, eq, inArray, lt, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { motivoParaNoEnviar } from "@/lib/recordatorios";
import { SendError, sendText } from "@/server/inbox/send";

/**
 * 080 — El barrido que envía los recordatorios retenidos cuando llega su hora
 * (`retener.ts`). Dentro del proceso, como el del despacho y el de los
 * webhooks; lo que lo hace fiable es la tabla `held_follow_up`.
 *
 * A lo sumo uno: la fila pasa a `enviando` ANTES de enviar. Si el proceso
 * muere justo ahí, al rato se marca `descartado` («interrumpido») en vez de
 * reintentarla: un recordatorio perdido cuesta menos que uno repetido.
 *
 * El núcleo opera sobre un puerto para probarlo sin base
 * (tests/unit/recordatorios-worker.test.ts).
 */

const INTERVALO_MS = 60_000;
const POR_TANDA = 20;
export const ENVIANDO_VENCE_MS = 10 * 60_000;

export type Retenido = {
  id: string;
  organizationId: string;
  conversationId: string;
  texto: string;
  createdAt: Date;
};

export type ContextoDeEnvio = {
  aiEnabled: boolean;
  handoffAt: Date | null;
  lastInboundAt: Date | null;
  isTest: boolean;
  agenteEncendido: boolean;
};

export interface PuertoRecordatorios {
  /** `enviando` desde antes de `antesDe` ⇒ `descartado` («interrumpido»). */
  descartarInterrumpidos(antesDe: Date, now: Date): Promise<void>;
  /** Reserva atómica de hasta `n` vencidos: pasan de `pendiente` a `enviando`. */
  tomarVencidos(now: Date, n: number): Promise<Retenido[]>;
  contexto(r: Retenido): Promise<ContextoDeEnvio | null>;
  /** Envía; lanza `SendError` si el canal no lo admite. */
  enviar(r: Retenido): Promise<void>;
  cerrar(r: Retenido, status: "enviado" | "descartado", motivo: string | null, now: Date): Promise<void>;
}

type Estado = { timer: NodeJS.Timeout | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroRecordatorios?: Estado };

function estado(): Estado {
  if (!g.__voceroRecordatorios) g.__voceroRecordatorios = { timer: null, corriendo: false };
  return g.__voceroRecordatorios;
}

export function iniciarRecordatorios(): void {
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void barridoRecordatorios(), INTERVALO_MS);
  e.timer.unref?.();
}

export async function barridoRecordatorios(
  now = new Date(),
  puerto: PuertoRecordatorios = puertoDrizzle()
): Promise<void> {
  const e = estado();
  if (e.corriendo) return;
  e.corriendo = true;
  try {
    await puerto.descartarInterrumpidos(new Date(now.getTime() - ENVIANDO_VENCE_MS), now);
    const tomados = await puerto.tomarVencidos(now, POR_TANDA);
    for (const r of tomados) {
      try {
        await enviarUno(puerto, r, now);
      } catch (err) {
        console.error(`[recordatorios] ${r.id}: ${err instanceof Error ? err.message : err}`);
        await puerto.cerrar(r, "descartado", "error", now).catch(() => {});
      }
    }
  } catch (err) {
    console.error("[recordatorios] fallo en el barrido:", err instanceof Error ? err.message : err);
  } finally {
    e.corriendo = false;
  }
}

async function enviarUno(puerto: PuertoRecordatorios, r: Retenido, now: Date): Promise<void> {
  const ctx = await puerto.contexto(r);
  if (!ctx) {
    await puerto.cerrar(r, "descartado", "sin_conversacion", now);
    return;
  }
  const motivo = motivoParaNoEnviar({
    retenidoEn: r.createdAt,
    ultimoEntrante: ctx.lastInboundAt,
    aiEnabled: ctx.aiEnabled,
    handoffAt: ctx.handoffAt,
    agenteEncendido: ctx.agenteEncendido,
    isTest: ctx.isTest,
  });
  if (motivo) {
    console.info(`[recordatorios] ${r.id} en ${r.conversationId}: descartado (${motivo})`);
    await puerto.cerrar(r, "descartado", motivo, now);
    return;
  }
  try {
    await puerto.enviar(r);
  } catch (err) {
    if (err instanceof SendError) {
      // La ventana de 24 h cerró, el canal se desconectó…: no se reintenta.
      console.info(`[recordatorios] ${r.id} en ${r.conversationId}: no salió (${err.code})`);
      await puerto.cerrar(r, "descartado", err.code, now);
      return;
    }
    throw err;
  }
  console.info(`[recordatorios] ${r.id} en ${r.conversationId}: enviado a su hora`);
  await puerto.cerrar(r, "enviado", null, now);
}

/* ---------------- Implementación con Drizzle ---------------- */

export function puertoDrizzle(): PuertoRecordatorios {
  const db = getDb();
  const t = schema.heldFollowUp;
  return {
    async descartarInterrumpidos(antesDe, now) {
      await db
        .update(t)
        .set({ status: "descartado", motivo: "interrumpido", updatedAt: now })
        .where(and(eq(t.status, "enviando"), lt(t.updatedAt, antesDe)));
    },
    async tomarVencidos(now, n) {
      const vencidos = await db
        .select({ id: t.id })
        .from(t)
        .where(and(eq(t.status, "pendiente"), lte(t.sendAt, now)))
        .orderBy(t.sendAt)
        .limit(n);
      if (vencidos.length === 0) return [];
      return db
        .update(t)
        .set({ status: "enviando", updatedAt: now })
        .where(
          and(
            inArray(
              t.id,
              vencidos.map((v) => v.id)
            ),
            eq(t.status, "pendiente")
          )
        )
        .returning({
          id: t.id,
          organizationId: t.organizationId,
          conversationId: t.conversationId,
          texto: t.texto,
          createdAt: t.createdAt,
        });
    },
    async contexto(r) {
      const [conv] = await db
        .select({
          aiEnabled: schema.conversation.aiEnabled,
          handoffAt: schema.conversation.handoffAt,
          lastInboundAt: schema.conversation.lastInboundAt,
          isTest: schema.conversation.isTest,
        })
        .from(schema.conversation)
        .where(
          scoped(schema.conversation.organizationId, r.organizationId, eq(schema.conversation.id, r.conversationId))
        )
        .limit(1);
      if (!conv) return null;
      const [perfil] = await db
        .select({ enabled: schema.agentProfile.enabled })
        .from(schema.agentProfile)
        .where(scoped(schema.agentProfile.organizationId, r.organizationId))
        .limit(1);
      return { ...conv, agenteEncendido: perfil?.enabled ?? false };
    },
    async enviar(r) {
      await sendText({
        conversationId: r.conversationId,
        organizationId: r.organizationId,
        text: r.texto,
        aiGenerated: true,
      });
    },
    async cerrar(r, status, motivo, now) {
      await db
        .update(t)
        .set({ status, motivo, updatedAt: now })
        .where(scoped(t.organizationId, r.organizationId, eq(t.id, r.id)));
    },
  };
}
