#!/bin/sh
# ============================================================
# CRM marca blanca — actualizar la app en vivo SIN tocar la base ni los datos.
#
# Recrea únicamente el servicio `app` (`--no-deps`): Postgres, el agente y
# todos los volúmenes (vocero_pg, vocero_app_data…) siguen como están. Las
# migraciones nuevas se aplican solas al arrancar el contenedor nuevo, y la
# semilla del superadmin es idempotente.
#
# Uso (desde la carpeta del clon, en el servidor):
#   ./scripts/update-live.sh            # imagen del registro si existe; si no, build
#   ./scripts/update-live.sh --build    # fuerza construir desde este clon
# ============================================================
set -eu

cd "$(dirname "$0")/.."

echo "[update-live] git pull…"
if [ -d .git ]; then
  git pull --ff-only
else
  echo "[update-live] (sin .git: se omite el pull)"
fi

# Construir desde ESTE clon (lo recién bajado), no desde el remoto.
export CRM_BUILD_CONTEXT="${CRM_BUILD_CONTEXT:-.}"
export SOURCE_COMMIT="$(git rev-parse HEAD 2>/dev/null || echo "")"

if [ "${1:-}" = "--build" ]; then
  echo "[update-live] construyendo la app desde el código…"
  docker compose build --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" app
else
  echo "[update-live] bajando la imagen publicada de la app…"
  if ! docker compose pull app; then
    echo "[update-live] no se pudo bajar la imagen: se construye desde el código"
    docker compose build --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" app
  fi
fi

echo "[update-live] recreando SOLO la app (Postgres y volúmenes intactos)…"
docker compose up -d --no-deps app

echo "[update-live] esperando /api/health…"
PUERTO="${PORT:-$(grep -E '^PORT=' .env 2>/dev/null | tail -n1 | cut -d= -f2 | tr -cd '0-9')}"
PUERTO="${PUERTO:-3003}"
i=0
until curl -fsS "http://127.0.0.1:${PUERTO}/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 40 ]; then
    echo "[update-live] la app no respondió a tiempo; revisa: docker compose logs --tail=100 app" >&2
    exit 1
  fi
  sleep 3
done
echo "[update-live] listo: la app responde en el puerto ${PUERTO}."
