# Configuración de la instancia

Cada despliegue es un negocio. Lo que lo distingue va en
`config/instancia.json` (o en la ruta de `INSTANCE_CONFIG`). La semilla lo
aplica en cada arranque del contenedor, **solo sobre lo que falta**: lo que el
dueño edite después en la app nunca se pisa.

Para empezar: copia `instancia.example.json` a `instancia.json` y ajústalo.
Sin `instancia.json`, la instancia arranca solo con lo del `.env`.

| Clave | Qué crea | Cuándo |
|---|---|---|
| `organizacion`, `negocio` | Nombre del negocio y a qué se dedica | Al crear la organización |
| `marca` (`nombre`, `acento`, `moneda`) | Ajustes → Marca | Si nunca se guardó una marca |
| `zonaHoraria`, `agenda` | Ajustes → Agenda (horario, duración de la cita) | Si nunca se guardó la agenda |
| `agente` | Perfil del agente; `instruccionesArchivo` apunta a un `.md` | Si no hay perfil o sus instrucciones están vacías |
| `etapas` | Columnas del Pipeline, con su evento de Meta | Si no hay ninguna etapa |
| `conocimiento` | Base de conocimiento: `{pregunta, respuesta}`, `{bloque}` o `{archivo}` | Si no hay ninguna entrada |
| `campos` | Campos personalizados de contactos | Los que falten por clave |
| `servicios` | Servicios y Precios (`monto` en unidades, no centavos) | Los que falten por categoría + nombre |
| `respuestasRapidas` | `/atajos` de la Bandeja | Los que falten por atajo |

El `.env` gana sobre el archivo en lo que comparten (`SUPERADMIN_ORG_NAME`,
`BUSINESS_DESCRIPTION`, `BRAND_*`). Un archivo inválido no tumba el arranque:
se avisa en el log y no se aplica.
