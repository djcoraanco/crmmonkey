import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { citasPorRecordar, marcarRecordada } from "@/server/agenda/recordatorios";
import { conSesion } from "@/server/http/compartido";

/**
 * 081 — Recordatorios de cita para una automatización externa.
 *
 * GET `?hours=24` (1–168): las citas por recordar. Las que no tienen un
 * WhatsApp utilizable van aparte, en `sinWhatsapp`, para que nadie les
 * intente enviar y se puedan corregir a mano.
 */
export const GET = conSesion(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const raw = new URL(req.url).searchParams.get("hours")?.trim() || "24";
  const horas = Number(raw);
  if (!Number.isInteger(horas) || horas < 1 || horas > 168) {
    return apiError(422, "invalid_hours", "hours debe ser un entero de 1 a 168");
  }
  const citas = await citasPorRecordar(session.organizationId, horas);
  return Response.json({
    reminders: citas.filter((c) => c.whatsapp),
    sinWhatsapp: citas.filter((c) => !c.whatsapp),
  });
});

const postSchema = z.object({
  bookingId: z.string().min(1),
  startUtc: z.iso.datetime(),
});

/** Marca el recordatorio como enviado: deja de salir en GET, salvo que la cita se mueva. */
export const POST = conSesion(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const ok = await marcarRecordada(
    session.organizationId,
    body.data.bookingId,
    new Date(body.data.startUtc)
  );
  if (!ok) return apiError(404, "not_found", "No hay una cita con ese id a esa hora (¿se movió?)");
  return Response.json({ ok: true });
});
