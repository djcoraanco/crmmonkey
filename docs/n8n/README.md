# Recordatorios de citas con n8n y Evolution API

n8n pregunta al CRM qué citas faltan por recordar, las manda por Evolution API
y le avisa al CRM cuáles salieron. Flujo listo para importar:
[recordatorios-citas.json](recordatorios-citas.json).

## 1. En el CRM

1. Variable de entorno `API_V1=on` y Redeploy (el compose de Coolify ya la trae encendida).
2. Ajustes → API y MCP → crea una llave llamada «n8n» con los permisos **read**
   y **operate**. Cópiala: se ve una sola vez (empieza con `vk_`).

## 2. En n8n

1. Workflows → Import from File → `recordatorios-citas.json`.
2. Crea dos credenciales de tipo **Header Auth**:

   | Nombre | Name | Value |
   |---|---|---|
   | CRM | `Authorization` | `Bearer vk_…` (con la palabra Bearer y un espacio) |
   | Evolution | `apikey` | la API key de Evolution |

3. Elige «CRM» en los nodos **Citas por recordar** y **Marcar recordada**, y
   «Evolution» en **Enviar por Evolution**.
4. En **Configuración** pon la URL del CRM y la de Evolution (sin `/` al final),
   el nombre de la instancia y el del negocio.
5. Prueba con **Execute workflow** y una cita tuya dentro de las próximas 24 h.
   Ejecútalo otra vez: no debe repetir el mensaje. Luego actívalo.

## Cómo se comporta

- Corre a las 7:00 y a las 18:00 (zona horaria en Settings del flujo) y toma las
  citas de las próximas 24 h. Cada cita se recuerda **una vez**; si se mueve,
  se vuelve a recordar. Las canceladas no salen.
- Espera 20 s entre mensajes. Si un envío falla, sigue con los demás y lo
  reintenta en la próxima corrida.
- El número sale del campo «WhatsApp» del contacto; si no hay, del teléfono del
  chat. Los que no se entienden vienen en `sinWhatsapp` y no se les envía.
- Formato de Evolution API **v2** (`{ number, text }`). En la v1 el cuerpo es
  `{ number, textMessage: { text } }`.

## Antes de usarlo

- Evolution API con conexión por QR no es la API oficial de WhatsApp: Meta puede
  suspender el número. Usa uno distinto del principal, escribe solo a quien dio
  su número para su cita y no bajes la espera entre mensajes.
- Las respuestas llegan al WhatsApp de ese número, no a la bandeja del CRM.
- Un número conectado a la API oficial de Meta no puede estar a la vez aquí.

## API

`GET /api/v1/bookings/reminders?hours=24` (read) →
`{ reminders: [{ bookingId, startUtc, nombre, whatsapp, whatsappOriginal, correo, fecha, hora }], sinWhatsapp: [...] }`

`POST /api/v1/bookings/reminders` (operate) con `{ bookingId, startUtc }` →
`{ ok: true }`, o 404 si la cita ya no está a esa hora.
