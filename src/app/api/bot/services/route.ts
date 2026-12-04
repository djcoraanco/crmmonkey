import { apiError } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { serviciosDelBot } from "@/server/services";

export const dynamic = "force-dynamic";

/**
 * El catálogo activo de servicios y precios para cualquier cerebro
 * conectado (X-API-Key o Bearer con `BOT_API_KEY`). Cada servicio trae su
 * precio estructurado (`pricingType`, `priceCents`, `currency`, `unitLabel`)
 * y ya redactado (`priceText`); `quoteRequired: true` = no hay precio y el
 * agente NO debe estimarlo.
 */
export async function GET(req: Request) {
  const denied = requireBotKey(req);
  if (denied) return denied;
  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }
  return Response.json({ services: await serviciosDelBot(organizationId) });
}
