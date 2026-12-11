# 080 — Recordatorios en horario

## Problema

El cerebro (Nea) manda UN recordatorio a quien deja de responder,
`FOLLOWUP_HOURS` (4 h) después, a la hora que caiga. En Plaza Saint Michelle
los clientes escriben de noche y el recordatorio les llegaba de madrugada.
El CRM no decide cuándo lo piensa el cerebro, pero todo lo que el cerebro
manda pasa por `POST /api/bot/messages`.

## Qué hace

- **Ajustes → Agente → «Horario de los recordatorios»**: lista de horas
  (`agent_profile.follow_up_times`, HH:MM en la zona del negocio). Vacía =
  como siempre, a cualquier hora.
- Un **recordatorio** es lo que el cerebro manda cuando el cliente lleva
  `UMBRAL_SEGUIMIENTO_MIN` (60 min) o más sin escribir. Las respuestas a lo
  que el cliente acaba de escribir salen siempre al momento.
- Cada hora abre una ventana de `VENTANA_MIN` (60 min): con 08:00, 14:00 y
  18:00, uno de las 14:20 sale ya; uno de las 3:12 espera a las 8:00; uno de
  las 21:45, a las 8:00 del día siguiente.
- Fuera de hora, el CRM lo guarda en `held_follow_up` y contesta 200
  `{ status: "scheduled", sendAt, messageId: "hfu_…" }`. Uno pendiente por
  conversación: uno nuevo reemplaza al anterior.
- El barrido (`src/server/recordatorios/worker.ts`, cada 60 s, en el
  proceso) lo envía a su hora, salvo que el cliente haya escrito después
  (`cliente_escribio`), la IA esté en pausa (`ia_pausada`), el agente esté
  apagado, sea del Laboratorio, o el canal lo rechace (p. ej.
  `window_closed`): entonces se descarta con ese motivo.
- A lo sumo uno: pasa a `enviando` antes de enviar; lo que queda así tras un
  reinicio se descarta (`interrumpido`), no se repite.
- Archivo de instancia: `agente.horasDeRecordatorios` (lo aplica una
  revisión nueva; ausente no toca lo de la app). MCP y API v1:
  `followUpTimes` en el perfil del agente.

## Fuera de alcance

Cambiar cuándo piensa Nea el recordatorio (`FOLLOWUP_HOURS` es de Nea) o
mandar más de uno.

## Pruebas

`tests/unit/recordatorios.test.ts` (horas, ventanas, la ruta retiene o
envía) · `tests/unit/recordatorios-worker.test.ts` (el barrido) ·
`tests/unit/instancia-config.test.ts` (la clave del archivo).
