import { conSesion } from "@/server/http/compartido";
import { apiError, parseBody } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { reorderSchema, serviceInputSchema, servicePatchSchema } from "@/lib/services";
import {
  borrarServicio,
  cargarCatalogoBase,
  crearServicio,
  editarServicio,
  listarServicios,
  reordenarServicios,
  ServiceError,
} from "@/server/services";
import { getBranding } from "@/server/branding";

/**
 * «Servicios y Precios». Leer: todo el equipo (lo consultan al
 * cotizar). Crear, editar, reordenar, borrar y cargar la semilla: solo quien
 * configura.
 */

type Params = { params: Promise<{ id: string }> };

function prohibido(): Response {
  return apiError(403, "forbidden", "Solo quien administra edita el catálogo de servicios");
}

function deError(err: unknown): Response {
  if (err instanceof ServiceError) return apiError(err.status, err.code, err.message);
  throw err;
}

export const GET = conSesion(async (session) => {
  return Response.json({
    services: await listarServicios(session.organizationId),
    puedeEditar: canConfigure(session.role),
  });
});

export const POST = conSesion(async (session, req: Request) => {
  if (!canConfigure(session.role)) return prohibido();
  const body = await parseBody(req, serviceInputSchema);
  if (!body.ok) return body.response;
  const service = await crearServicio(session.organizationId, body.data);
  return Response.json({ service }, { status: 201 });
});

export const PATCH = conSesion(async (session, req: Request, ctx: Params) => {
  if (!canConfigure(session.role)) return prohibido();
  const { id } = await ctx.params;
  const body = await parseBody(req, servicePatchSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json({ service: await editarServicio(session.organizationId, id, body.data) });
  } catch (err) {
    return deError(err);
  }
});

export const DELETE = conSesion(async (session, _req: Request, ctx: Params) => {
  if (!canConfigure(session.role)) return prohibido();
  const { id } = await ctx.params;
  try {
    await borrarServicio(session.organizationId, id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return deError(err);
  }
});

export const REORDER = conSesion(async (session, req: Request) => {
  if (!canConfigure(session.role)) return prohibido();
  const body = await parseBody(req, reorderSchema);
  if (!body.ok) return body.response;
  await reordenarServicios(session.organizationId, body.data.ids);
  return Response.json({ services: await listarServicios(session.organizationId) });
});

export const SEED = conSesion(async (session) => {
  if (!canConfigure(session.role)) return prohibido();
  const branding = await getBranding(session.organizationId);
  const resultado = await cargarCatalogoBase(session.organizationId, branding.currency);
  return Response.json({
    ...resultado,
    services: await listarServicios(session.organizationId),
  });
});
