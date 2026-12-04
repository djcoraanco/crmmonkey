/**
 * Orígenes confiables de Better Auth detrás de un proxy (Nginx,
 * Caddy, Traefik, 1Panel).
 *
 * Se confía en la URL pública (`APP_BASE_URL`) y en el host con el que el
 * proxy entregó la petición (`x-forwarded-host` y `host`), en sus variantes
 * `http`/`https` y con los puertos 3000 (el del contenedor) y 3003 (el que
 * publica el compose). `origin` y `referer` se ACEPTAN solo si su host es uno
 * de esos: confiar en cualquier `origin` que llegue anularía la protección
 * CSRF del login. Pura, para probarla sin servidor.
 */

const PUERTOS_EXTRA = ["3000", "3003"];

function hostDe(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const limpio = valor.split(",")[0]!.trim();
  if (!limpio) return null;
  try {
    return new URL(limpio.includes("://") ? limpio : `http://${limpio}`).host.toLowerCase();
  } catch {
    return null;
  }
}

/** `crm.empresa.com:3003` → variantes http/https con y sin puertos conocidos. */
function variantes(host: string): string[] {
  const sinPuerto = host.replace(/:\d+$/, "");
  const hosts = new Set([host, sinPuerto, ...PUERTOS_EXTRA.map((p) => `${sinPuerto}:${p}`)]);
  const out: string[] = [];
  for (const h of hosts) {
    out.push(`http://${h}`, `https://${h}`);
  }
  return out;
}

export function origenesConfiables(
  appBaseUrl: string | undefined,
  headers?: Pick<Headers, "get"> | null
): string[] {
  const base = hostDe(appBaseUrl);
  const delProxy = [hostDe(headers?.get("x-forwarded-host")), hostDe(headers?.get("host"))].filter(
    (h): h is string => Boolean(h)
  );
  const propios = new Set<string>([...(base ? [base] : []), ...delProxy]);
  const sinPuerto = new Set([...propios].map((h) => h.replace(/:\d+$/, "")));

  // `origin` / `referer` solo si apuntan a uno de los hosts propios.
  for (const cabecera of ["origin", "referer"]) {
    const h = hostDe(headers?.get(cabecera));
    if (h && sinPuerto.has(h.replace(/:\d+$/, ""))) propios.add(h);
  }

  const out = new Set<string>();
  for (const h of propios) for (const v of variantes(h)) out.add(v);
  return [...out];
}
