import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { edicionSchema, reglaDeBaja, reglaDeEdicion } from "@/server/equipo";

/** Ajustes → Equipo: quién edita y quita cuentas, y con qué resguardos. */

const DUENO = { userId: "u_dueno", role: "owner" };
const OTRO = { userId: "u_otro", role: "member" };
const nada = { email: false, password: false, currentPassword: false };

describe("editar cuentas", () => {
  it("solo el propietario", () => {
    expect(reglaDeEdicion({ userId: "u_x", role: "admin" }, OTRO, nada)?.status).toBe(403);
    expect(reglaDeEdicion({ userId: "u_x", role: "member" }, OTRO, nada)?.status).toBe(403);
    expect(reglaDeEdicion(DUENO, OTRO, { ...nada, email: true, password: true })).toBeNull();
  });

  it("una cuenta de otra organización no existe", () => {
    expect(reglaDeEdicion(DUENO, null, nada)?.status).toBe(404);
  });

  it("cambiar tu correo o tu contraseña pide la actual; el nombre no", () => {
    const yo = { userId: DUENO.userId, role: "owner" };
    expect(reglaDeEdicion(DUENO, yo, { ...nada, email: true })?.code).toBe("current_password_required");
    expect(reglaDeEdicion(DUENO, yo, { ...nada, password: true })?.code).toBe("current_password_required");
    expect(reglaDeEdicion(DUENO, yo, { ...nada, email: true, currentPassword: true })).toBeNull();
    expect(reglaDeEdicion(DUENO, yo, nada)).toBeNull();
  });

  it("el correo se normaliza y una edición vacía no pasa", () => {
    expect(edicionSchema.parse({ email: "  Dueno@Empresa.COM " }).email).toBe("dueno@empresa.com");
    expect(edicionSchema.safeParse({}).success).toBe(false);
    expect(edicionSchema.safeParse({ password: "corta" }).success).toBe(false);
  });
});

describe("quitar cuentas", () => {
  it("solo el propietario, nunca la propia", () => {
    expect(reglaDeBaja({ userId: "u_x", role: "admin" }, OTRO)?.status).toBe(403);
    expect(reglaDeBaja(DUENO, { userId: DUENO.userId, role: "owner" })?.code).toBe("self");
    expect(reglaDeBaja(DUENO, null)?.status).toBe(404);
    expect(reglaDeBaja(DUENO, OTRO)).toBeNull();
  });
});

describe("la ruta", () => {
  it("solo exporta handlers y dynamic, y pasa por el módulo con las reglas", () => {
    const src = readFileSync(
      path.resolve(import.meta.dirname, "..", "..", "src/app/api/settings/team/[memberId]/route.ts"),
      "utf8"
    );
    const exportados = [...src.matchAll(/export const (\w+)/g)].map((m) => m[1]);
    expect(exportados.sort()).toEqual(["DELETE", "PATCH", "dynamic"]);
    expect(src).toContain("editarMiembro");
    expect(src).toContain("quitarMiembro");
  });
});
