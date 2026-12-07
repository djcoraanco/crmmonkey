import { apiError, parseBody, withAuth } from "@/lib/api";
import { edicionSchema, editarMiembro, quitarMiembro } from "@/server/equipo";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ memberId: string }> };

/** Editar nombre, correo o contraseña de una cuenta (solo el propietario). */
export const PATCH = withAuth(async (session, req: Request, ctx: Ctx) => {
  const { memberId } = await ctx.params;
  const body = await parseBody(req, edicionSchema);
  if (!body.ok) return body.response;
  const r = await editarMiembro(session, memberId, body.data);
  if (!r.ok) return apiError(r.error.status, r.error.code, r.error.message);
  return Response.json({ ok: true });
});

/** Quitar una cuenta del equipo (solo el propietario; nunca la propia). */
export const DELETE = withAuth(async (session, _req: Request, ctx: Ctx) => {
  const { memberId } = await ctx.params;
  const r = await quitarMiembro(session, memberId);
  if (!r.ok) return apiError(r.error.status, r.error.code, r.error.message);
  return Response.json({ ok: true });
});
