# 081 — Recordatorios de cita por n8n

**Problema.** El negocio quiere recordar las citas por WhatsApp con su propio
n8n + Evolution API. La API v1 daba las citas sin teléfono y sin saber cuáles
ya se recordaron.

**Qué hace.** `GET/POST /api/v1/bookings/reminders`, detrás de `API_V1` y
`AGENDA`. GET da las citas activas y reales de las próximas `hours` horas con
el número en formato internacional. POST guarda en `booking.reminded_for` la
hora recordada; si la cita se mueve deja de coincidir y vuelve a salir.

**Soberanía.** El CRM no llama a n8n ni a Evolution, ni guarda sus
credenciales: ellos preguntan. Si fallan, el CRM sigue igual.

**Número dudoso ⇒ no se envía**: va en `sinWhatsapp`.

Guía y flujo: [docs/n8n](../../docs/n8n/README.md). Pruebas:
`tests/unit/recordatorio-cita.test.ts`.
