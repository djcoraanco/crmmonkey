import { and, asc, count, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { newId } from "@/lib/db/ids";
import { isValidHex } from "@/lib/branding";
import { isCurrency, type Currency } from "@/lib/money";
import type { ConfigInstancia } from "@/server/instancia/config";

/**
 * Seed automático e idempotente del Administrador (marca blanca).
 *
 * Al arrancar el contenedor (después de las migraciones) y con
 * `pnpm seed:superadmin`, deja la instancia lista para entrar sin registro
 * público, con la identidad del negocio que diga el entorno:
 *
 *  1. usuario con `SUPERADMIN_EMAIL` (normalizado: trim + minúsculas) y
 *     `SUPERADMIN_NAME`;
 *  2. su credencial en `account` (`provider_id = credential`) con el hash de
 *     `SUPERADMIN_PASSWORD` — si la contraseña del entorno cambió, se
 *     sincroniza; si es la misma, no se toca;
 *  3. la organización principal (la única de la instancia) con
 *     `SUPERADMIN_ORG_NAME`, si no existe;
 *  4. su membresía `owner`;
 *  5. las etapas del pipeline si la organización no tiene ninguna;
 *  6. el perfil del agente, con instrucciones a partir de `BUSINESS_DESCRIPTION`
 *     si está vacío;
 *  7. la marca inicial (`BRAND_NAME`, `BRAND_ACCENT`, `BRAND_CURRENCY`) SOLO si
 *     la organización todavía no tiene una guardada: lo que el dueño cambie en
 *     Ajustes → Marca nunca se pisa.
 *
 * Re-ejecutable: correrlo N veces deja exactamente lo mismo. El núcleo opera
 * sobre un `PuertoSemilla` para poder probar la idempotencia sin base.
 */

export type EtapaSemilla = { name: string; kind: "open" | "won" | "lost"; capiEvent: string | null };

export const ETAPAS_BASE: EtapaSemilla[] = [
  { name: "Nuevo", kind: "open", capiEvent: "Lead" },
  { name: "En conversación", kind: "open", capiEvent: null },
  { name: "Cotización enviada", kind: "open", capiEvent: "InitiateCheckout" },
  { name: "Llamada / cita agendada", kind: "open", capiEvent: "Schedule" },
  { name: "Cliente", kind: "won", capiEvent: "Purchase" },
  { name: "Perdido", kind: "lost", capiEvent: null },
];

export type PerfilSemilla = {
  name: string;
  tone: string | null;
  greeting: string | null;
  instructions: string | null;
  escalationRules: string | null;
  /** Horas para que la IA vuelva sola a una conversación en pausa; null = nunca. */
  reactivateAfterHours: number | null;
};

/** Perfil inicial del agente para el negocio de la instancia. Pura. */
export function perfilBase(orgName: string, negocio: string | null): PerfilSemilla {
  const giro = negocio?.trim() || null;
  return {
    name: `Asistente de ${orgName}`,
    tone: "Cálido, profesional y claro. Mensajes breves, en español, con emojis moderados.",
    greeting: giro
      ? `¡Hola! 👋 Soy el asistente de ${orgName}. Te ayudo con ${giro}. ¿En qué te puedo ayudar?`
      : `¡Hola! 👋 Soy el asistente de ${orgName}. ¿En qué te puedo ayudar?`,
    instructions: [
      giro
        ? `Eres el asistente comercial de ${orgName}: ${giro}.`
        : `Eres el asistente comercial de ${orgName}.`,
      "Tu objetivo es entender lo que necesita el cliente, explicarle el servicio adecuado según el catálogo de «Servicios y Precios» y reunir los datos necesarios para cotizar o agendar.",
      "Nunca inventes precios ni tiempos: usa solo lo que dice el catálogo. Si un servicio requiere cotización personalizada, ofrece hablar con un asesor humano o agendar una llamada.",
    ].join("\n"),
    escalationRules:
      "Pasa la conversación a un asesor humano cuando: el cliente lo pida; requiera una cotización personalizada y prefiera hablar con alguien; haya una queja, un pedido urgente o un tema de pagos/facturación.",
    reactivateAfterHours: 24,
  };
}

/** Marca inicial que sale del entorno (todo opcional). */
export type MarcaSemilla = { name?: string; accent?: string; currency?: Currency };

export type ConfigSuperadmin = {
  email: string;
  password: string;
  name: string;
  orgName: string;
  /** A qué se dedica el negocio (para el saludo y las instrucciones del agente). */
  negocio?: string | null;
  marca?: MarcaSemilla | null;
  /** Del archivo de la instancia: etapas y perfil del agente propios. */
  etapas?: EtapaSemilla[];
  perfil?: PerfilSemilla;
};

/** Lee la marca inicial del entorno; valores inválidos se ignoran. Pura. */
export function leerMarcaInicial(env: Record<string, string | undefined>): MarcaSemilla | null {
  const marca: MarcaSemilla = {};
  const name = env.BRAND_NAME?.trim();
  if (name) marca.name = name.slice(0, 30);
  const accent = env.BRAND_ACCENT?.trim().toLowerCase();
  if (accent && isValidHex(accent)) marca.accent = accent;
  const currency = env.BRAND_CURRENCY?.trim().toUpperCase();
  if (isCurrency(currency)) marca.currency = currency;
  return Object.keys(marca).length ? marca : null;
}

/**
 * Lee y valida la configuración. null = no configurado (el seed se omite).
 * El entorno gana sobre el archivo de la instancia en lo que comparten
 * (nombre de la organización, giro, marca). Pura.
 */
export function leerConfigSuperadmin(
  env: Record<string, string | undefined>,
  instancia: ConfigInstancia | null = null
): { ok: true; config: ConfigSuperadmin } | { ok: false; motivo: string } {
  const email = env.SUPERADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const password = env.SUPERADMIN_PASSWORD ?? "";
  const name = env.SUPERADMIN_NAME?.trim() || "Administrador";
  const orgName =
    env.SUPERADMIN_ORG_NAME?.trim() ||
    instancia?.organizacion ||
    env.BRAND_NAME?.trim() ||
    instancia?.marca?.name ||
    "Mi negocio";
  if (!email && !password) return { ok: false, motivo: "sin SUPERADMIN_EMAIL ni SUPERADMIN_PASSWORD: se omite" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.startsWith("reemplaza")) {
    return { ok: false, motivo: "SUPERADMIN_EMAIL no es un correo válido" };
  }
  if (password.length < 8 || password.startsWith("REEMPLAZA")) {
    return { ok: false, motivo: "SUPERADMIN_PASSWORD debe tener al menos 8 caracteres" };
  }
  const negocio = env.BUSINESS_DESCRIPTION?.trim() || instancia?.negocio || null;
  const marcaEnv = leerMarcaInicial(env);
  const marca = instancia?.marca || marcaEnv ? { ...instancia?.marca, ...marcaEnv } : null;
  return {
    ok: true,
    config: {
      email,
      password,
      name,
      orgName,
      negocio,
      marca,
      ...(instancia?.etapas ? { etapas: instancia.etapas } : {}),
      ...(instancia?.agente ? { perfil: instancia.agente } : {}),
    },
  };
}

export type Hasher = {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /**
   * Huella estable de la contraseña del ENTORNO (HMAC con el secreto de la
   * instancia): sirve para saber si `SUPERADMIN_PASSWORD` cambió desde el
   * último arranque sin guardar nada que se pueda probar contra el login.
   */
  huella(password: string): string;
};

/**
 * Lo que el seed sembró la última vez (en `organization.metadata.superadmin`).
 * Con esto, lo que el propietario cambie en Ajustes → Equipo (correo,
 * nombre, contraseña) sobrevive a los reinicios: el entorno solo vuelve a
 * mandar cuando SUS valores cambian.
 */
export type RegistroSuperadmin = { userId: string; email: string; name: string; huella: string };

/** Lo que el seed necesita de la base (implementado con Drizzle abajo). */
export interface PuertoSemilla {
  usuarioPorEmail(email: string): Promise<{ id: string; name: string } | null>;
  usuarioPorId(id: string): Promise<{ id: string; name: string } | null>;
  cambiarEmail(id: string, email: string): Promise<void>;
  registro(orgId: string): Promise<RegistroSuperadmin | null>;
  guardarRegistro(orgId: string, registro: RegistroSuperadmin): Promise<void>;
  crearUsuario(u: { id: string; name: string; email: string }): Promise<void>;
  renombrarUsuario(id: string, name: string): Promise<void>;
  credencial(userId: string): Promise<{ id: string; password: string | null } | null>;
  crearCredencial(c: { id: string; userId: string; password: string }): Promise<void>;
  cambiarPassword(accountId: string, password: string): Promise<void>;
  organizacionPrincipal(): Promise<{ id: string } | null>;
  crearOrganizacion(o: { id: string; name: string; slug: string }): Promise<void>;
  membresia(userId: string, orgId: string): Promise<{ id: string; role: string } | null>;
  crearMembresia(m: { id: string; userId: string; orgId: string; role: string }): Promise<void>;
  cambiarRol(memberId: string, role: string): Promise<void>;
  contarEtapas(orgId: string): Promise<number>;
  crearEtapas(orgId: string, etapas: EtapaSemilla[]): Promise<void>;
  perfil(orgId: string): Promise<{ id: string; instructions: string | null } | null>;
  crearPerfil(orgId: string, perfil: PerfilSemilla): Promise<void>;
  completarPerfil(perfilId: string, instructions: string): Promise<void>;
  /** ¿La organización ya tiene una marca guardada (en Ajustes → Marca)? */
  tieneMarca(orgId: string): Promise<boolean>;
  guardarMarca(orgId: string, marca: MarcaSemilla): Promise<void>;
}

export type ResultadoSemilla = {
  usuario: "creado" | "existente" | "correo_actualizado";
  password: "creada" | "sincronizada" | "sin_cambios";
  organizacion: "creada" | "existente";
  membresia: "creada" | "promovida" | "existente";
  etapas: "creadas" | "existentes";
  perfil: "creado" | "completado" | "existente";
  marca: "aplicada" | "existente" | "omitida";
};

export async function sembrarSuperadmin(
  puerto: PuertoSemilla,
  config: ConfigSuperadmin,
  hasher: Hasher
): Promise<ResultadoSemilla> {
  const email = config.email.trim().toLowerCase();
  const r = {} as ResultadoSemilla;

  // 1. Organización principal (una instancia = un negocio)
  let org = await puerto.organizacionPrincipal();
  if (!org) {
    org = { id: newId("organization") };
    await puerto.crearOrganizacion({ id: org.id, name: config.orgName, slug: "principal" });
    r.organizacion = "creada";
  } else {
    r.organizacion = "existente";
  }
  const registro = r.organizacion === "existente" ? await puerto.registro(org.id) : null;

  // 2. Usuario. Si el correo del entorno no existe pero el seed ya sembró a
  // alguien: o el propietario cambió su correo en la app (el entorno sigue
  // igual → se respeta), o cambió SUPERADMIN_EMAIL (→ se le pone el nuevo).
  let usuario = await puerto.usuarioPorEmail(email);
  if (usuario) {
    r.usuario = "existente";
  } else if (registro && (usuario = await puerto.usuarioPorId(registro.userId))) {
    if (registro.email === email) {
      r.usuario = "existente";
    } else {
      await puerto.cambiarEmail(usuario.id, email);
      r.usuario = "correo_actualizado";
    }
  } else {
    usuario = { id: newId("user"), name: config.name };
    await puerto.crearUsuario({ id: usuario.id, name: config.name, email });
    r.usuario = "creado";
  }
  const mismoSembrado = registro?.userId === usuario.id;
  if (r.usuario !== "creado" && usuario.name !== config.name && !(mismoSembrado && registro?.name === config.name)) {
    await puerto.renombrarUsuario(usuario.id, config.name);
  }

  // 3. Credencial (hash de Better Auth: el mismo que verifica el login). Si
  // SUPERADMIN_PASSWORD no cambió desde el último arranque, la contraseña que
  // el propietario haya puesto en la app se respeta.
  const huella = hasher.huella(config.password);
  const cred = await puerto.credencial(usuario.id);
  if (!cred) {
    await puerto.crearCredencial({
      id: newId("account"),
      userId: usuario.id,
      password: await hasher.hash(config.password),
    });
    r.password = "creada";
  } else if (mismoSembrado && registro?.huella === huella) {
    r.password = "sin_cambios";
  } else if (!cred.password || !(await hasher.verify(cred.password, config.password))) {
    await puerto.cambiarPassword(cred.id, await hasher.hash(config.password));
    r.password = "sincronizada";
  } else {
    r.password = "sin_cambios";
  }

  // 4. Membresía owner
  const m = await puerto.membresia(usuario.id, org.id);
  if (!m) {
    await puerto.crearMembresia({ id: newId("member"), userId: usuario.id, orgId: org.id, role: "owner" });
    r.membresia = "creada";
  } else if (m.role !== "owner") {
    await puerto.cambiarRol(m.id, "owner");
    r.membresia = "promovida";
  } else {
    r.membresia = "existente";
  }

  // 5. Etapas del pipeline
  if ((await puerto.contarEtapas(org.id)) === 0) {
    await puerto.crearEtapas(org.id, config.etapas ?? ETAPAS_BASE);
    r.etapas = "creadas";
  } else {
    r.etapas = "existentes";
  }

  // 6. Perfil del agente
  const base = config.perfil ?? perfilBase(config.orgName, config.negocio ?? null);
  const perfil = await puerto.perfil(org.id);
  if (!perfil) {
    await puerto.crearPerfil(org.id, base);
    r.perfil = "creado";
  } else if (!perfil.instructions?.trim() && base.instructions) {
    await puerto.completarPerfil(perfil.id, base.instructions);
    r.perfil = "completado";
  } else {
    r.perfil = "existente";
  }

  // 7. Marca inicial: solo si nunca se guardó una
  if (!config.marca) {
    r.marca = "omitida";
  } else if (await puerto.tieneMarca(org.id)) {
    r.marca = "existente";
  } else {
    await puerto.guardarMarca(org.id, config.marca);
    r.marca = "aplicada";
  }

  await puerto.guardarRegistro(org.id, { userId: usuario.id, email, name: config.name, huella });
  return r;
}

/* ---------------- Implementación con Drizzle ---------------- */

type Db = PostgresJsDatabase<typeof schema>;

export function puertoDrizzle(db: Db): PuertoSemilla {
  return {
    async usuarioPorEmail(email) {
      const [u] = await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.email, email))
        .limit(1);
      return u ?? null;
    },
    async crearUsuario(u) {
      await db.insert(schema.user).values({ ...u, emailVerified: true });
    },
    async usuarioPorId(id) {
      const [u] = await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.id, id))
        .limit(1);
      return u ?? null;
    },
    async cambiarEmail(id, email) {
      await db.update(schema.user).set({ email, updatedAt: new Date() }).where(eq(schema.user.id, id));
    },
    async registro(orgId) {
      const r = leerMetadata(await metadataDe(db, orgId)).superadmin as Partial<RegistroSuperadmin> | undefined;
      return r && typeof r.userId === "string" && typeof r.email === "string"
        ? { userId: r.userId, email: r.email, name: String(r.name ?? ""), huella: String(r.huella ?? "") }
        : null;
    },
    async guardarRegistro(orgId, registro) {
      const meta = leerMetadata(await metadataDe(db, orgId));
      meta.superadmin = registro;
      await db
        .update(schema.organization)
        .set({ metadata: JSON.stringify(meta) })
        .where(eq(schema.organization.id, orgId));
    },
    async renombrarUsuario(id, name) {
      await db.update(schema.user).set({ name, updatedAt: new Date() }).where(eq(schema.user.id, id));
    },
    async credencial(userId) {
      const [a] = await db
        .select({ id: schema.account.id, password: schema.account.password })
        .from(schema.account)
        .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "credential")))
        .limit(1);
      return a ?? null;
    },
    async crearCredencial(c) {
      await db.insert(schema.account).values({
        id: c.id,
        accountId: c.userId,
        providerId: "credential",
        userId: c.userId,
        password: c.password,
      });
    },
    async cambiarPassword(accountId, password) {
      await db
        .update(schema.account)
        .set({ password, updatedAt: new Date() })
        .where(eq(schema.account.id, accountId));
    },
    async organizacionPrincipal() {
      const [o] = await db
        .select({ id: schema.organization.id })
        .from(schema.organization)
        .orderBy(asc(schema.organization.createdAt))
        .limit(1);
      return o ?? null;
    },
    async crearOrganizacion(o) {
      await db.insert(schema.organization).values(o);
    },
    async membresia(userId, orgId) {
      const [m] = await db
        .select({ id: schema.member.id, role: schema.member.role })
        .from(schema.member)
        .where(and(eq(schema.member.userId, userId), eq(schema.member.organizationId, orgId)))
        .limit(1);
      return m ?? null;
    },
    async crearMembresia(m) {
      await db.insert(schema.member).values({ id: m.id, userId: m.userId, organizationId: m.orgId, role: m.role });
    },
    async cambiarRol(memberId, role) {
      await db.update(schema.member).set({ role }).where(eq(schema.member.id, memberId));
    },
    async contarEtapas(orgId) {
      const [c] = await db
        .select({ n: count() })
        .from(schema.pipelineStage)
        .where(eq(schema.pipelineStage.organizationId, orgId));
      return c?.n ?? 0;
    },
    async crearEtapas(orgId, etapas) {
      await db.insert(schema.pipelineStage).values(
        etapas.map((e, i) => ({
          id: newId("stage"),
          organizationId: orgId,
          name: e.name,
          position: i,
          kind: e.kind,
          capiEvent: e.capiEvent as (typeof schema.pipelineStage.$inferInsert)["capiEvent"],
        }))
      );
    },
    async perfil(orgId) {
      const [p] = await db
        .select({ id: schema.agentProfile.id, instructions: schema.agentProfile.instructions })
        .from(schema.agentProfile)
        .where(eq(schema.agentProfile.organizationId, orgId))
        .limit(1);
      return p ?? null;
    },
    async crearPerfil(orgId, perfil) {
      await db.insert(schema.agentProfile).values({
        id: newId("agentProfile"),
        organizationId: orgId,
        ...perfil,
      });
    },
    async completarPerfil(perfilId, instructions) {
      await db
        .update(schema.agentProfile)
        // Solo las instrucciones: el nombre, tono o saludo que el dueño ya
        // eligió no se pisan.
        .set({ instructions, updatedAt: new Date() })
        .where(eq(schema.agentProfile.id, perfilId));
    },
    async tieneMarca(orgId) {
      return Boolean(leerMetadata(await metadataDe(db, orgId)).branding);
    },
    async guardarMarca(orgId, marca) {
      const meta = leerMetadata(await metadataDe(db, orgId));
      meta.branding = marca;
      await db
        .update(schema.organization)
        .set({ metadata: JSON.stringify(meta) })
        .where(eq(schema.organization.id, orgId));
    },
  };
}

async function metadataDe(db: Db, orgId: string): Promise<string | null> {
  const [o] = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, orgId))
    .limit(1);
  return o?.metadata ?? null;
}

function leerMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const m = JSON.parse(metadata) as unknown;
    return typeof m === "object" && m !== null ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
