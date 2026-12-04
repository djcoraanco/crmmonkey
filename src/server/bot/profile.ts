import type { schema } from "@/lib/db";
import { renderKb } from "@/server/ai/prompts";
import { herramientasEfectivas, rolDe } from "@/lib/agent-roles";
import { reglasDelCatalogo, renderServiciosKb, type BotService } from "@/lib/services";

type AgentProfile = typeof schema.agentProfile.$inferSelect;
type KbEntry = typeof schema.kbEntry.$inferSelect;

/**
 * Payload del perfil del agente para un cerebro externo.
 *
 * `enabled` NO viaja: ese flag gobierna la IA in-process de Vocero; el bot
 * externo se pausa por conversación (`aiEnabled` del contexto y los handoffs),
 * no por este endpoint. `resources` nace vacío para que el shape del consumidor
 * no cambie cuando existan recursos alternativos reales.
 *
 * 034 — `role` y `tools`: qué hace el agente y con qué herramientas (las
 * claves de `src/lib/agent-roles.ts`; `escalar` siempre). Aditivas: un cerebro
 * que no las conozca las ignora y enciende todo, como antes.
 *
 * 036 — `llm`: con qué piensa el cerebro sin llave propia. `path` es el proxy
 * (`/api/bot/llm`, que le pone la llave de Ajustes → IA) y `model`, el que
 * eligió el negocio. `null` sin proveedor de IA configurado o con la llave
 * pausada: el cerebro no tiene con qué pensar por el CRM.
 */
export type BotLlm = { path: string; model: string } | null;

export function serializeBotProfile(
  profile: AgentProfile,
  kb: KbEntry[],
  llm: BotLlm = null,
  /**
   * El catálogo activo de «Servicios y Precios». Aditivo: sin
   * servicios, `kb` e `instructions` salen igual que siempre y `services`
   * viaja vacío. Con servicios, el catálogo se suma al conocimiento en texto
   * y sus reglas (nunca inventar un precio; sin precio → asesor o llamada) a
   * las instrucciones, que es lo que cualquier cerebro lee.
   */
  services: BotService[] = [],
  opts: { agenda?: boolean } = {}
) {
  const SEPARADOR = "\n\n";
  const catalogo = renderServiciosKb(services);
  const kbTexto = renderKb(kb);
  const instrucciones = profile.instructions ?? null;
  return {
    profile: {
      name: profile.name,
      tone: profile.tone ?? null,
      instructions:
        services.length > 0
          ? [instrucciones, reglasDelCatalogo({ agenda: opts.agenda ?? false })]
              .filter(Boolean)
              .join(SEPARADOR)
          : instrucciones,
      escalationRules: profile.escalationRules ?? null,
      greeting: profile.greeting ?? null,
      role: rolDe(profile.role).clave,
      tools: herramientasEfectivas(profile.tools),
    },
    kb: catalogo ? (kb.length > 0 ? kbTexto + SEPARADOR + catalogo : catalogo) : kbTexto,
    resources: [] as { label: string; url: string }[],
    llm,
    services,
  };
}
