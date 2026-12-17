# Configuración de la instancia

Cada despliegue es un negocio. Lo que lo distingue va en
`config/instancia.json` (o en la ruta de `INSTANCE_CONFIG`). La semilla lo
aplica en cada arranque del contenedor, **solo sobre lo que falta**: lo que el
dueño edite después en la app nunca se pisa.

Para empezar: copia `instancia.example.json` a `instancia.json` y ajústalo.
Sin `instancia.json`, la instancia arranca solo con lo del `.env`.
Copia también `agente.example.md` a `agente.md`, cambia lo que está entre
corchetes y apunta `instruccionesArchivo` a ese archivo.

Las claves de la ficha que el agente guarda (`correo_electronico`, `whatsapp`…)
tienen que coincidir con la etiqueta de un campo de `campos`. El campo
«WhatsApp» es el que usan los recordatorios de citas por n8n:
[docs/n8n](../docs/n8n/README.md).

| Clave | Qué crea | Cuándo |
|---|---|---|
| `revision` | Al subirla (2, 3…), REEMPLAZA el agente (tono, saludo, instrucciones, escalado), todo el conocimiento, la agenda y el nombre del negocio y de la marca con los del archivo | Una vez por revisión nueva |
| `organizacion`, `negocio` | Nombre del negocio y a qué se dedica | Al crear la organización |
| `marca` (`nombre`, `acento`, `moneda`) | Ajustes → Marca | Si nunca se guardó una marca |
| `zonaHoraria`, `agenda` | Ajustes → Agenda (`horario`, `duracionMinutos`, `inicioCadaMinutos`: cada cuánto puede empezar una cita, `avisoMinimoHoras`, `diasAdelante`) | Si nunca se guardó la agenda |
| `agenda.diasCerrados` | Feriados (`"2026-12-25"`): un bloqueo en Citas que cubre todo el horario de ese día. No cancela citas ya hechas | Cada fecha una sola vez, sin subir `revision`; si el dueño quita el bloqueo, no vuelve |
| `agente` | Perfil del agente; `instruccionesArchivo` apunta a un `.md` | Si no hay perfil o sus instrucciones están vacías |
| `agente.horasDeRecordatorios` | Horas (`"08:00"`, 24 h, zona del negocio) a las que pueden salir los recordatorios del agente; fuera de ellas esperan a la siguiente. `[]` = a cualquier hora | Con una `revision` nueva |
| `etapas` | Columnas del Pipeline, con su evento de Meta | Si no hay ninguna etapa |
| `conocimiento` | Base de conocimiento: `{pregunta, respuesta}`, `{bloque}` o `{archivo}` | Si no hay ninguna entrada |
| `campos` | Campos personalizados de contactos | Los que falten por clave |
| `servicios` | Servicios y Precios (`monto` en unidades, no centavos) | Los que falten por categoría + nombre |
| `respuestasRapidas` | `/atajos` de la Bandeja | Los que falten por atajo |

Para cambiar el prompt o el conocimiento de una instancia ya desplegada:
edita los archivos, sube `revision` en `instancia.json` y despliega. Ojo: lo
que el dueño haya cambiado en esas dos pantallas se reemplaza. Cada cosa se
siembra una sola vez: lo que el dueño borre o renombre no reaparece. Los
textos respetan los topes de la app (8000 caracteres por instrucciones y por
bloque de conocimiento).

El `.env` gana sobre el archivo en lo que comparten (`SUPERADMIN_ORG_NAME`,
`BUSINESS_DESCRIPTION`, `BRAND_*`). Un archivo inválido no tumba el arranque:
se avisa en el log y no se aplica.
