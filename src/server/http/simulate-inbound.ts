import { z } from "zod";
import { conSesion } from "@/server/http/compartido";
import { apiError, parseBody } from "@/lib/api";
import { SimulacionError, simularEntrante } from "@/server/inbox/simular-entrante";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ text: z.string().trim().min(1).max(4096) });

/** `POST /api/conversations/[id]/simulate-inbound` («Simular cliente»). */
export const POST = conSesion(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const r = await simularEntrante({
      organizationId: session.organizationId,
      conversationId: id,
      text: body.data.text,
    });
    return Response.json({ ok: true, ...r }, { status: 201 });
  } catch (err) {
    if (err instanceof SimulacionError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
