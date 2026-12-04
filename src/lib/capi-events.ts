/**
 * Eventos estándar de la Conversions API de Meta que una columna del
 * Pipeline puede reportar al llegar un lead (`pipeline_stage.capi_event`).
 */
export const CAPI_EVENTS = [
  "Lead",
  "Contact",
  "Schedule",
  "SubmitApplication",
  "InitiateCheckout",
  "Purchase",
] as const;

export type CapiEvent = (typeof CAPI_EVENTS)[number];

export const CAPI_EVENT_LABELS: Record<CapiEvent, string> = {
  Lead: "Lead (prospecto)",
  Contact: "Contact (contacto)",
  Schedule: "Schedule (cita agendada)",
  SubmitApplication: "SubmitApplication (solicitud)",
  InitiateCheckout: "InitiateCheckout (cotización enviada)",
  Purchase: "Purchase (venta)",
};
