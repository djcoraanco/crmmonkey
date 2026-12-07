# Despliegue del CRM (marca blanca)

Una instancia = un negocio. Cada despliegue se configura entero desde su `.env`:
quién es el dueño, cómo se llama el CRM, su color, su moneda y a qué se dedica
el negocio. Lo demás (logo, favicon, catálogo, agente) se termina en la app.

## 1. Identidad del negocio (`.env`)

| Variable | Para qué |
|---|---|
| `APP_BASE_URL` | URL pública con https (la del dominio o proxy). |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | El dueño. Se crea al arrancar; cambiar la contraseña aquí y reiniciar la sincroniza. |
| `SUPERADMIN_NAME` | Nombre del usuario dueño. |
| `SUPERADMIN_ORG_NAME` | Nombre del negocio (si falta, usa `BRAND_NAME` o «Mi negocio»). |
| `BRAND_NAME` | Nombre del CRM en la barra, el login y la pestaña. |
| `BRAND_ACCENT` | Color de acento, hex de 6 dígitos (p. ej. `#009c98`). |
| `BRAND_CURRENCY` | Moneda ISO (`MXN`, `USD`, `COP`, `EUR`…). |
| `BUSINESS_DESCRIPTION` | A qué se dedica: arma el saludo y las instrucciones iniciales del agente. |

Para configurar más a fondo (agente con sus instrucciones, conocimiento, etapas
del pipeline, campos, servicios, respuestas rápidas, zona horaria y horario de
la agenda), crea `config/instancia.json` en el repo del cliente: ver
[config/README.md](config/README.md). El `.env` gana en lo que comparten.

`BRAND_*` se aplica **una sola vez**, al primer arranque. Después todo se cambia
en **Ajustes → Marca** y el `.env` ya no lo pisa. Igual con el perfil del
agente: solo se llena si está vacío.

Secretos (genera uno distinto por instancia y no los reutilices):

```bash
openssl rand -hex 24      # POSTGRES_PASSWORD, META_WEBHOOK_VERIFY_TOKEN
openssl rand -base64 32   # BETTER_AUTH_SECRET, ENCRYPTION_KEY
openssl rand -hex 32      # BOT_API_KEY
```

`ENCRYPTION_KEY` no se cambia nunca: con otra, los tokens guardados ya no se
leen. `POSTGRES_PASSWORD` solo cuenta la primera vez que arranca la base.

## 2. Imagen

La CI (`.github/workflows/imagen.yml`) publica `ghcr.io/<dueño>/<repo>:latest`
en cada push a `main`. El compose la baja (`CRM_IMAGE`, `CRM_TAG`); si no puede,
la construye desde `CRM_BUILD_CONTEXT` (por defecto `.`, el clon).

- Paquete **privado** en GHCR: en el servidor, `docker login ghcr.io` con tu
  usuario de GitHub y un token con `read:packages` (o hazlo público en
  GitHub → Packages → Package settings).
- Sin registro: `CRM_BUILD_CONTEXT=https://USUARIO:TOKEN@github.com/USUARIO/REPO.git#main`
  y `docker compose up -d --build`.

## 3. Escenarios

### A. Servidor con Docker y HTTPS automático (Caddy)

```bash
git clone https://github.com/USUARIO/REPO.git crm && cd crm
cp .env.example .env        # rellena lo de la sección 1, DOMAIN y APP_BASE_URL
docker compose --profile caddy up -d
```

### B. Panel con reverse proxy (aaPanel, Nginx, Plesk…)

Usa `deploy/aapanel/docker-compose.yml` y `deploy/aapanel/env.example`
(autocontenidos: se pegan tal cual en «Add compose»). La app queda solo en
`127.0.0.1:PORT`; el proxy del sitio apunta a `http://127.0.0.1:PORT` con
`$host` como dominio enviado.

En el sitio del proxy:
- **SSL** (Let's Encrypt) y forzar HTTPS: Meta exige HTTPS para el webhook.
- `client_max_body_size 25m;` para subir adjuntos.
- Si la bandeja tarda en actualizarse: `proxy_buffering off;` y
  `proxy_read_timeout 3600s;` (la app ya manda `X-Accel-Buffering: no`).

### C. Coolify

1. **New Resource → Private Repository** (o Public), con este repo y la rama
   `main`. Build pack: **Docker Compose**; «Docker Compose Location»:
   `/docker-compose.coolify.yml`.
2. **Environment Variables** → vista «Developer»: pega el `.env` de la
   instancia (sección 1).
3. En el servicio `app`, **Domains**: `https://TU_DOMINIO:3000` (el `:3000`
   le dice a Coolify a qué puerto del contenedor apuntar; el HTTPS lo pone
   Coolify). El DNS del dominio debe apuntar al servidor de Coolify.
   Coolify muestra también, vacías, las demás variables que el compose
   menciona (`BRAIN_*`, `WHISPER_*`, `BRAND_*`…): déjalas vacías, el compose
   de Coolify les da su valor por defecto.
4. **Deploy**. La imagen se construye desde el repo, con `config/` dentro.
   Para actualizar: push a `main` y «Redeploy» (o el webhook de Coolify).

### D. Render o Fly

`render.yaml` y `fly.toml` ya traen los módulos encendidos; añade en la
plataforma las variables de la sección 1.

### Varias instancias en el mismo servidor

Una carpeta (o un compose en el panel) por negocio, cada una con su `.env`, su
`PORT` distinto (3001, 3002…) y su propio dominio en el proxy. Compose aísla los
volúmenes por nombre de proyecto: no compartas carpeta ni nombre de proyecto.

## 4. Actualizar sin tocar la base

```bash
./scripts/update-live.sh            # imagen publicada; si no, build
./scripts/update-live.sh --build    # fuerza construir desde el clon
```

En un panel: `docker compose pull app && docker compose up -d app` (o
`up -d --build app` si construyes). Las migraciones corren solas al arrancar.

Automático: `docker compose --profile autoupdate up -d` levanta Watchtower, que
solo recrea `app` (para un registro privado, `REGISTRY_USER` y
`REGISTRY_TOKEN`).

## 5. Respaldos

**Ajustes → Respaldos** descarga un `.json.gz` con las tablas de la
organización. Respaldo completo del servidor:

```bash
docker compose exec postgres pg_dump -U postgres vocero | gzip > respaldo-$(date +%F).sql.gz
```

Los adjuntos y el logo viven en el volumen `/data` de `app`: respáldalo aparte.

## 6. Notas

- **Orígenes confiables (login):** el host de `APP_BASE_URL`, `x-forwarded-host`
  y `host`, en http y https y en los puertos 3000 y 3003. Un `origin` ajeno no se
  vuelve confiable (CSRF).
- **Simular cliente** (Bandeja) solo en conversaciones de prueba: en una real
  responde 409 `solo_pruebas`.
- **Catálogo de ejemplo** (Servicios y Precios): un botón carga servicios de
  muestra (rótulos, impresión y marketing) para editarlos; es opcional.
