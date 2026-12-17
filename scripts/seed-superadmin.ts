/**
 * CLI del seed del administrador: `pnpm seed:superadmin` (local) o
 * `node seed-superadmin.mjs` dentro del contenedor (lo corre el entrypoint en
 * cada arranque, después de las migraciones). Idempotente.
 *
 * Lee SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_NAME y (opcionales)
 * SUPERADMIN_ORG_NAME, BUSINESS_DESCRIPTION y BRAND_NAME/BRAND_ACCENT/
 * BRAND_CURRENCY de `process.env` o del `.env`. Si existe el archivo de la
 * instancia (`INSTANCE_CONFIG`, por defecto `config/instancia.json`), aplica
 * además su agente, etapas, conocimiento, campos, servicios, respuestas
 * rápidas y agenda (solo lo que falte). Sin ellas, no hace nada y
 * sale con 0: el arranque nunca se cae por el seed. La contraseña jamás se
 * imprime.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import * as schema from "@/lib/db/schema";
import {
  leerConfigSuperadmin,
  puertoDrizzle,
  sembrarSuperadmin,
} from "@/server/auth/superadmin-seed";
import { leerConfigInstancia, type ConfigInstancia } from "@/server/instancia/config";
import { puertoInstanciaDrizzle, sembrarInstancia } from "@/server/instancia/semilla";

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

/** El archivo de la instancia: null si no hay o si es inválido (se avisa). */
function leerInstancia(): ConfigInstancia | null {
  const ruta = path.resolve(env.INSTANCE_CONFIG?.trim() || "config/instancia.json");
  if (!existsSync(ruta)) {
    console.log(`[seed-instancia] sin ${ruta}: se usa solo el entorno`);
    return null;
  }
  try {
    const dir = path.dirname(ruta);
    const r = leerConfigInstancia(JSON.parse(readFileSync(ruta, "utf8")), (rel) => {
      const p = path.resolve(dir, rel);
      // Solo archivos dentro de la carpeta de la configuración.
      if (!p.startsWith(dir + path.sep) || !existsSync(p)) return null;
      return readFileSync(p, "utf8");
    });
    if (!r.ok) {
      const lista = r.errores.map((e) => `  - ${e}`).join("\n");
      console.error(`[seed-instancia] ${ruta} inválido; no se aplica:\n${lista}`);
      return null;
    }
    return r.config;
  } catch (err) {
    console.error(`[seed-instancia] no se pudo leer ${ruta}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

const instancia = leerInstancia();
const leido = leerConfigSuperadmin(env, instancia);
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
    huella: (password) =>
      createHmac("sha256", env.BETTER_AUTH_SECRET || "superadmin").update(password).digest("hex"),
  });
  console.log(
    `[seed-superadmin] ${leido.config.email}: usuario ${r.usuario}, contraseña ${r.password}, ` +
      `organización ${r.organizacion}, membresía ${r.membresia}, etapas ${r.etapas}, perfil ${r.perfil}, marca ${r.marca}`
  );
  if (instancia) {
    const org = await puertoDrizzle(db).organizacionPrincipal();
    if (org) {
      const moneda = leido.config.marca?.currency ?? "MXN";
      const ri = await sembrarInstancia(puertoInstanciaDrizzle(db), org.id, instancia, moneda);
      console.log(
        `[seed-instancia] conocimiento ${ri.conocimiento}, campos +${ri.campos}, servicios +${ri.servicios}, ` +
          `respuestas rápidas +${ri.respuestasRapidas}, agenda ${ri.agenda}` +
          (ri.diasCerrados === undefined ? "" : `, días cerrados +${ri.diasCerrados}`) +
          (ri.revision ? `, revisión ${ri.revision} aplicada (agente, conocimiento, agenda y nombre reemplazados)` : "")
      );
    }
  }
} catch (err) {
  // Nunca tumba el arranque: la app sigue y el error queda en el log.
  console.error("[seed-superadmin] falló:", err instanceof Error ? err.message : err);
} finally {
  await sql.end().catch(() => {});
}
