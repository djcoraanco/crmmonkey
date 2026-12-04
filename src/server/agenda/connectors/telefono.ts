import type { AgendaConnector, MeetingResult } from "@/server/agenda/connectors/types";

/**
 * Cita telefónica / llamada de asesoría.
 *
 * Como el enlace fijo, no habla con nadie: la «reunión» es una llamada al
 * teléfono del contacto, así que no hay enlace que crear ni que prometer
 * (`joinUrl: null` y `perBookingLink: false`, por lo que la cita nunca queda
 * con «enlace pendiente»).
 */
export const telefonoConnector: AgendaConnector<Record<string, never>> = {
  id: "telefono",
  requiresCredentials: false,

  async createMeeting(): Promise<MeetingResult> {
    return { externalId: null, joinUrl: null };
  },
  async updateMeeting() {},
  async deleteMeeting() {},
  async testConnection() {
    return { ok: true, detail: "La llamada telefónica no requiere conexión" };
  },
};
