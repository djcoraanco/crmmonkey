import { conSesion } from "@/server/http/compartido";
import { apiError, parseBody } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { customFieldInputSchema, customFieldPatchSchema } from "@/lib/custom-fields";
import {
  borrarCampo,
  crearCampo,
  CustomFieldError,
  editarCampo,
  listarCampos,
} from "@/server/custom-fields";

/**
 * Definiciones de campos personalizados de contactos. Las lee todo
 * el equipo (para llenarlos); crearlas, editarlas o borrarlas es de quien
 * configura.
 */

type Params = { params: Promise<{ id: string }> };

function prohibido(): Response {
  return apiError(403, "forbidden", "Solo quien administra define campos personalizados");
}

function deError(err: unknown): Response {
  if (err instanceof CustomFieldError) return apiError(err.status, err.code, err.message);
  throw err;
}

export const GET = conSesion(async (session) => {
  return Response.json({
    fields: await listarCampos(session.organizationId),
    puedeEditar: canConfigure(session.role),
  });
});

export const POST = conSesion(async (session, req: Request) => {
  if (!canConfigure(session.role)) return prohibido();
  const body = await parseBody(req, customFieldInputSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json({ field: await crearCampo(session.organizationId, body.data) }, { status: 201 });
  } catch (err) {
    return deError(err);
  }
});

export const PATCH = conSesion(async (session, req: Request, ctx: Params) => {
  if (!canConfigure(session.role)) return prohibido();
  const { id } = await ctx.params;
  const body = await parseBody(req, customFieldPatchSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json({ field: await editarCampo(session.organizationId, id, body.data) });
  } catch (err) {
    return deError(err);
  }
});

export const DELETE = conSesion(async (session, _req: Request, ctx: Params) => {
  if (!canConfigure(session.role)) return prohibido();
  const { id } = await ctx.params;
  try {
    await borrarCampo(session.organizationId, id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return deError(err);
  }
});
