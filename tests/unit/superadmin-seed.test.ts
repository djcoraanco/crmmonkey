import { describe, expect, it } from "vitest";
import {
  ETAPAS_BASE,
  leerConfigSuperadmin,
  leerMarcaInicial,
  perfilBase,
  sembrarSuperadmin,
  type ConfigSuperadmin,
  type Hasher,
  type PuertoSemilla,
  type RegistroSuperadmin,
} from "@/server/auth/superadmin-seed";

/**
 * La semilla del superadmin corre en CADA arranque del contenedor:
 * tiene que ser idempotente (nada duplicado) y sincronizar la contraseña si
 * cambió en el entorno.
 */

/** Hasher de juguete: determinista y verificable. */
const hasher: Hasher = {
  hash: async (p) => `h(${p})`,
  verify: async (h, p) => h === `h(${p})`,
  huella: (p) => `f(${p})`,
};

type Estado = {
  usuarios: { id: string; name: string; email: string }[];
  cuentas: { id: string; userId: string; password: string | null }[];
  orgs: { id: string; name: string; slug: string }[];
  miembros: { id: string; userId: string; orgId: string; role: string }[];
  etapas: { orgId: string; name: string; capiEvent: string | null }[];
  perfiles: { id: string; orgId: string; instructions: string | null; name?: string }[];
  marcas: Record<string, unknown>;
  registros: Record<string, RegistroSuperadmin>;
};

function puertoEnMemoria(): { puerto: PuertoSemilla; s: Estado } {
  const s: Estado = { usuarios: [], cuentas: [], orgs: [], miembros: [], etapas: [], perfiles: [], marcas: {}, registros: {} };
  const puerto: PuertoSemilla = {
    usuarioPorEmail: async (email) => s.usuarios.find((u) => u.email === email) ?? null,
    usuarioPorId: async (id) => s.usuarios.find((u) => u.id === id) ?? null,
    cambiarEmail: async (id, email) => {
      const u = s.usuarios.find((x) => x.id === id);
      if (u) u.email = email;
    },
    registro: async (orgId) => s.registros[orgId] ?? null,
    guardarRegistro: async (orgId, r) => {
      s.registros[orgId] = r;
    },
    crearUsuario: async (u) => void s.usuarios.push(u),
    renombrarUsuario: async (id, name) => {
      const u = s.usuarios.find((x) => x.id === id);
      if (u) u.name = name;
    },
    credencial: async (userId) => s.cuentas.find((c) => c.userId === userId) ?? null,
    crearCredencial: async (c) => void s.cuentas.push(c),
    cambiarPassword: async (id, password) => {
      const c = s.cuentas.find((x) => x.id === id);
      if (c) c.password = password;
    },
    organizacionPrincipal: async () => s.orgs[0] ?? null,
    crearOrganizacion: async (o) => void s.orgs.push(o),
    membresia: async (userId, orgId) => s.miembros.find((m) => m.userId === userId && m.orgId === orgId) ?? null,
    crearMembresia: async (m) => void s.miembros.push(m),
    cambiarRol: async (id, role) => {
      const m = s.miembros.find((x) => x.id === id);
      if (m) m.role = role;
    },
    contarEtapas: async (orgId) => s.etapas.filter((e) => e.orgId === orgId).length,
    crearEtapas: async (orgId, etapas) => {
      for (const e of etapas) s.etapas.push({ orgId, name: e.name, capiEvent: e.capiEvent });
    },
    perfil: async (orgId) => s.perfiles.find((p) => p.orgId === orgId) ?? null,
    crearPerfil: async (orgId, p) =>
      void s.perfiles.push({ id: `ap_${orgId}`, orgId, instructions: p.instructions, name: p.name }),
    completarPerfil: async (id, instructions) => {
      const p = s.perfiles.find((x) => x.id === id);
      if (p) p.instructions = instructions;
    },
    tieneMarca: async (orgId) => orgId in s.marcas,
    guardarMarca: async (orgId, marca) => {
      s.marcas[orgId] = marca;
    },
  };
  return { puerto, s };
}

const CONFIG: ConfigSuperadmin = {
  email: "admin@empresa.com",
  password: "una-clave-segura",
  name: "Admin",
  orgName: "Mi Empresa",
};

describe("leerConfigSuperadmin", () => {
  it("normaliza el correo (trim + minúsculas)", () => {
    const r = leerConfigSuperadmin({ SUPERADMIN_EMAIL: "  Admin@Empresa.com ", SUPERADMIN_PASSWORD: "12345678" });
    expect(r.ok && r.config.email).toBe("admin@empresa.com");
    expect(r.ok && r.config.orgName).toBe("Mi negocio");
  });

  it("se omite sin variables y rechaza placeholders o contraseñas cortas", () => {
    expect(leerConfigSuperadmin({}).ok).toBe(false);
    expect(leerConfigSuperadmin({ SUPERADMIN_EMAIL: "a@b.co", SUPERADMIN_PASSWORD: "corta" }).ok).toBe(false);
    expect(
      leerConfigSuperadmin({ SUPERADMIN_EMAIL: "a@b.co", SUPERADMIN_PASSWORD: "REEMPLAZA_con_una_contraseña" }).ok
    ).toBe(false);
    expect(leerConfigSuperadmin({ SUPERADMIN_EMAIL: "no-es-correo", SUPERADMIN_PASSWORD: "12345678" }).ok).toBe(false);
  });
});

describe("leerMarcaInicial", () => {
  it("toma nombre, color y moneda válidos e ignora lo demás", () => {
    expect(leerMarcaInicial({})).toBeNull();
    expect(leerMarcaInicial({ BRAND_NAME: " Acme ", BRAND_ACCENT: "#FF5500", BRAND_CURRENCY: "usd" })).toEqual({
      name: "Acme",
      accent: "#ff5500",
      currency: "USD",
    });
    expect(leerMarcaInicial({ BRAND_ACCENT: "rojo", BRAND_CURRENCY: "XXX" })).toBeNull();
  });

  it("sin SUPERADMIN_ORG_NAME, la organización toma BRAND_NAME o «Mi negocio»", () => {
    const base = { SUPERADMIN_EMAIL: "a@b.co", SUPERADMIN_PASSWORD: "12345678" };
    const a = leerConfigSuperadmin({ ...base, BRAND_NAME: "Acme" });
    expect(a.ok && a.config.orgName).toBe("Acme");
    const b = leerConfigSuperadmin(base);
    expect(b.ok && b.config.orgName).toBe("Mi negocio");
  });
});

describe("sembrarSuperadmin", () => {
  it("la primera vez crea todo: usuario, credencial, org, dueño, etapas y perfil", async () => {
    const { puerto, s } = puertoEnMemoria();
    const r = await sembrarSuperadmin(puerto, CONFIG, hasher);
    expect(r).toEqual({
      usuario: "creado",
      password: "creada",
      organizacion: "creada",
      membresia: "creada",
      etapas: "creadas",
      perfil: "creado",
      marca: "omitida",
    });
    expect(s.usuarios).toHaveLength(1);
    expect(s.cuentas[0]?.password).toBe("h(una-clave-segura)");
    expect(s.miembros[0]?.role).toBe("owner");
    expect(s.etapas.map((e) => e.name)).toEqual(ETAPAS_BASE.map((e) => e.name));
  });

  it("re-ejecutarla no duplica nada", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, CONFIG, hasher);
    const r = await sembrarSuperadmin(puerto, CONFIG, hasher);
    expect(r).toEqual({
      usuario: "existente",
      password: "sin_cambios",
      organizacion: "existente",
      membresia: "existente",
      etapas: "existentes",
      perfil: "existente",
      marca: "omitida",
    });
    expect([s.usuarios, s.cuentas, s.orgs, s.miembros, s.perfiles].map((x) => x.length)).toEqual([1, 1, 1, 1, 1]);
    expect(s.etapas).toHaveLength(ETAPAS_BASE.length);
  });

  it("sincroniza la contraseña y el nombre si cambiaron en el entorno", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, CONFIG, hasher);
    const r = await sembrarSuperadmin(puerto, { ...CONFIG, password: "otra-clave-nueva", name: "Nuevo" }, hasher);
    expect(r.password).toBe("sincronizada");
    expect(s.cuentas[0]?.password).toBe("h(otra-clave-nueva)");
    expect(s.usuarios[0]?.name).toBe("Nuevo");
    expect(s.cuentas).toHaveLength(1);
  });

  it("promueve a dueño a un miembro existente y completa un perfil vacío", async () => {
    const { puerto, s } = puertoEnMemoria();
    s.usuarios.push({ id: "usr_1", name: CONFIG.name, email: CONFIG.email });
    s.orgs.push({ id: "org_1", name: "X", slug: "x" });
    s.miembros.push({ id: "mem_1", userId: "usr_1", orgId: "org_1", role: "member" });
    s.perfiles.push({ id: "ap_1", orgId: "org_1", instructions: "  " });
    const r = await sembrarSuperadmin(puerto, CONFIG, hasher);
    expect(r.membresia).toBe("promovida");
    expect(r.perfil).toBe("completado");
    expect(s.miembros[0]?.role).toBe("owner");
    expect(s.orgs).toHaveLength(1);
  });

  it("la marca del entorno se aplica una vez y nunca pisa lo guardado en Ajustes", async () => {
    const { puerto, s } = puertoEnMemoria();
    const conMarca = { ...CONFIG, marca: { name: "Acme CRM", accent: "#ff5500" } };
    expect((await sembrarSuperadmin(puerto, conMarca, hasher)).marca).toBe("aplicada");
    const orgId = s.orgs[0]!.id;
    expect(s.marcas[orgId]).toEqual({ name: "Acme CRM", accent: "#ff5500" });
    s.marcas[orgId] = { name: "Cambiado en Ajustes" };
    expect((await sembrarSuperadmin(puerto, conMarca, hasher)).marca).toBe("existente");
    expect(s.marcas[orgId]).toEqual({ name: "Cambiado en Ajustes" });
  });

  it("el perfil del agente se arma con el nombre y el giro del negocio", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, { ...CONFIG, orgName: "Acme", negocio: "pasteles a domicilio" }, hasher);
    expect(s.perfiles[0]?.name).toBe("Asistente de Acme");
    expect(s.perfiles[0]?.instructions).toContain("Acme: pasteles a domicilio.");
    expect(perfilBase("Acme", null).greeting).not.toContain("Te ayudo con");
  });

  it("el correo y la contraseña cambiados en la app sobreviven a un reinicio", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, CONFIG, hasher);
    // El propietario cambia en Ajustes → Equipo su correo, nombre y contraseña.
    s.usuarios[0]!.email = "nuevo@empresa.com";
    s.usuarios[0]!.name = "Dueño";
    s.cuentas[0]!.password = "h(clave-de-la-app)";
    const r = await sembrarSuperadmin(puerto, CONFIG, hasher);
    expect(r.usuario).toBe("existente");
    expect(r.password).toBe("sin_cambios");
    expect(s.usuarios).toHaveLength(1);
    expect(s.usuarios[0]).toMatchObject({ email: "nuevo@empresa.com", name: "Dueño" });
    expect(s.cuentas[0]?.password).toBe("h(clave-de-la-app)");
  });

  it("cambiar SUPERADMIN_EMAIL le pone el correo nuevo a la misma cuenta, sin duplicarla", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, CONFIG, hasher);
    const r = await sembrarSuperadmin(puerto, { ...CONFIG, email: "otro@empresa.com" }, hasher);
    expect(r.usuario).toBe("correo_actualizado");
    expect(s.usuarios).toHaveLength(1);
    expect(s.usuarios[0]?.email).toBe("otro@empresa.com");
    expect(s.miembros).toHaveLength(1);
  });

  it("cambiar SUPERADMIN_PASSWORD vuelve a mandar sobre la de la app", async () => {
    const { puerto, s } = puertoEnMemoria();
    await sembrarSuperadmin(puerto, CONFIG, hasher);
    s.cuentas[0]!.password = "h(clave-de-la-app)";
    const r = await sembrarSuperadmin(puerto, { ...CONFIG, password: "clave-del-servidor" }, hasher);
    expect(r.password).toBe("sincronizada");
    expect(s.cuentas[0]?.password).toBe("h(clave-del-servidor)");
  });

  it("las etapas base traen su evento de la CAPI", () => {
    expect(ETAPAS_BASE.some((e) => e.kind === "won" && e.capiEvent === "Purchase")).toBe(true);
    expect(ETAPAS_BASE.some((e) => e.kind === "lost")).toBe(true);
  });
});
