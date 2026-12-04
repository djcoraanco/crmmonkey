/**
 * CLI del seed del administrador: `pnpm seed:superadmin` (local) o
 * `node seed-superadmin.mjs` dentro del contenedor (lo corre el entrypoint en
 * cada arranque, después de las migraciones). Idempotente.
 *
 * Lee SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_NAME y (opcionales)
 * SUPERADMIN_ORG_NAME, BUSINESS_DESCRIPTION y BRAND_NAME/BRAND_ACCENT/
 * BRAND_CURRENCY de `process.env` o del `.env`. Sin ellas, no hace nada y
 * sale con 0: el arranque nunca se cae por el seed. La contraseña jamás se
 * imprime.
 */
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import * as schema from "@/lib/db/schema";
import {
  leerConfigSuperadmin,
  puertoDrizzle,
  sembrarSuperadmin,
} from "@/server/auth/superadmin-seed";

function leerDotEnv(): Record<string, string> {
  try {
    const out: Record<string, string> = {};
    for (const linea of readFileSync(".env", "utf8").split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(linea.trim());
      if (!m) continue;
      out[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
    }
    return out;
  } catch {
    return {};
  }
}

const env = { ...leerDotEnv(), ...process.env } as Record<string, string | undefined>;
const leido = leerConfigSuperadmin(env);
if (!leido.ok) {
  console.log(`[seed-superadmin] ${leido.motivo}`);
  process.exit(0);
}

const url = env.DATABASE_URL;
if (!url) {
  console.error("[seed-superadmin] DATABASE_URL no está definida");
  process.exit(0);
}

const sql = postgres(url, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });
try {
  const db = drizzle(sql, { schema });
  const r = await sembrarSuperadmin(puertoDrizzle(db), leido.config, {
    hash: (p) => hashPassword(p),
    verify: (hash, password) => verifyPassword({ hash, password }),
  });
  console.log(
    `[seed-superadmin] ${leido.config.email}: usuario ${r.usuario}, contraseña ${r.password}, ` +
      `organización ${r.organizacion}, membresía ${r.membresia}, etapas ${r.etapas}, perfil ${r.perfil}, marca ${r.marca}`
  );
} catch (err) {
  // Nunca tumba el arranque: la app sigue y el error queda en el log.
  console.error("[seed-superadmin] falló:", err instanceof Error ? err.message : err);
} finally {
  await sql.end().catch(() => {});
}
