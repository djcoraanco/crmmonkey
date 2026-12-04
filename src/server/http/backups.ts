import { conSesion } from "@/server/http/compartido";
import { apiError } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { armarRespaldo, comprimirRespaldo, nombreDelRespaldo } from "@/server/backups";
import { getBranding } from "@/server/branding";

/**
 * Ajustes → Respaldos. `GET` descarga el `.json.gz`; `POST` hace lo
 * mismo (para formularios y scripts que prefieren POST). Solo quien configura.
 */
async function descargar(session: Parameters<Parameters<typeof conSesion>[0]>[0]): Promise<Response> {
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra descarga respaldos");
  }
  const [respaldo, branding] = await Promise.all([
    armarRespaldo(session.organizationId),
    getBranding(session.organizationId),
  ]);
  const gz = comprimirRespaldo(respaldo);
  return new Response(new Uint8Array(gz), {
    status: 200,
    headers: {
      "content-type": "application/gzip",
      "content-disposition": `attachment; filename="${nombreDelRespaldo(new Date(), branding.name)}"`,
      "cache-control": "no-store",
      "x-backup-tables": String(Object.keys(respaldo.tables).length),
    },
  });
}

export const GET = conSesion(async (session) => descargar(session));
export const POST = conSesion(async (session) => descargar(session));
