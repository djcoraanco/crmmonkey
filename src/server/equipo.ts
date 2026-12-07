import { and, eq, ne } from "drizzle-orm";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

/**
 * Ajustes → Equipo: editar y quitar cuentas.
 *
 * Solo el propietario gestiona el equipo. Puede:
 *  - cambiar nombre, correo y contraseña de cualquier cuenta, también la suya
 *    (el propietario del sistema cambia aquí su correo sin tocar el servidor);
 *  - quitar a cualquier otra cuenta. Quitar BORRA la cuenta: una instancia es
 *    un negocio y una cuenta sin organización no sirve; así el correo queda
 *    libre para volver a crearla. Sus notas y movimientos quedan sin autor.
 *
 * Cambiar el correo o la contraseña PROPIOS pide la contraseña actual: una
 * sesión robada no basta para quedarse con la cuenta del propietario. Al
 * restablecer la contraseña de OTRA cuenta se cierran sus sesiones.
 */

export const edicionSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    password: z.string().min(8).max(128).optional(),
    currentPassword: z.string().max(128).optional(),
  })
  .refine((v) => v.name !== undefined || v.email !== undefined || v.password !== undefined, "Nada que cambiar");

export type Edicion = z.infer<typeof edicionSchema>;

export type ErrorEquipo = { status: number; code: string; message: string };

type Objetivo = { userId: string; role: string };

/** Reglas, sin base. null = permitido. Pura. */
export function reglaDeEdicion(
  actor: { userId: string; role: string },
  objetivo: Objetivo | null,
  cambios: { email: boolean; password: boolean; currentPassword: boolean }
): ErrorEquipo | null {
  if (actor.role !== "owner") return { status: 403, code: "forbidden", message: "Solo el propietario gestiona el equipo" };
  if (!objetivo) return { status: 404, code: "not_found", message: "Esa cuenta no es de este equipo" };
  const propia = objetivo.userId === actor.userId;
  if (propia && (cambios.email || cambios.password) && !cambios.currentPassword) {
    return {
      status: 422,
      code: "current_password_required",
      message: "Para cambiar tu correo o tu contraseña escribe tu contraseña actual",
    };
  }
  return null;
}

/** Reglas para quitar una cuenta. null = permitido. Pura. */
export function reglaDeBaja(actor: { userId: string; role: string }, objetivo: Objetivo | null): ErrorEquipo | null {
  if (actor.role !== "owner") return { status: 403, code: "forbidden", message: "Solo el propietario gestiona el equipo" };
  if (!objetivo) return { status: 404, code: "not_found", message: "Esa cuenta no es de este equipo" };
  if (objetivo.userId === actor.userId) {
    return { status: 409, code: "self", message: "No puedes quitar tu propia cuenta" };
  }
  return null;
}

async function miembro(organizationId: string, memberId: string): Promise<Objetivo | null> {
  const [m] = await getDb()
    .select({ userId: schema.member.userId, role: schema.member.role })
    .from(schema.member)
    .where(and(scoped(schema.member.organizationId, organizationId), eq(schema.member.id, memberId)))
    .limit(1);
  return m ?? null;
}

async function credencial(userId: string) {
  const [a] = await getDb()
    .select({ id: schema.account.id, password: schema.account.password })
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "credential")))
    .limit(1);
  return a ?? null;
}

export async function editarMiembro(
  actor: { userId: string; organizationId: string; role: string },
  memberId: string,
  cambios: Edicion
): Promise<{ ok: true } | { ok: false; error: ErrorEquipo }> {
  const objetivo = await miembro(actor.organizationId, memberId);
  const regla = reglaDeEdicion(actor, objetivo, {
    email: cambios.email !== undefined,
    password: cambios.password !== undefined,
    currentPassword: Boolean(cambios.currentPassword),
  });
  if (regla || !objetivo) return { ok: false, error: regla ?? { status: 404, code: "not_found", message: "No encontrado" } };

  const db = getDb();
  const cred = await credencial(objetivo.userId);
  const propia = objetivo.userId === actor.userId;
  if (propia && (cambios.email !== undefined || cambios.password !== undefined)) {
    const valida = cred?.password
      ? await verifyPassword({ hash: cred.password, password: cambios.currentPassword ?? "" })
      : false;
    if (!valida) {
      return { ok: false, error: { status: 422, code: "wrong_password", message: "La contraseña actual no es correcta" } };
    }
  }

  if (cambios.email !== undefined) {
    const [ocupado] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(and(eq(schema.user.email, cambios.email), ne(schema.user.id, objetivo.userId)))
      .limit(1);
    if (ocupado) {
      return { ok: false, error: { status: 409, code: "duplicate", message: "Ya existe una cuenta con ese correo" } };
    }
  }

  await db.transaction(async (tx) => {
    if (cambios.name !== undefined || cambios.email !== undefined) {
      await tx
        .update(schema.user)
        .set({
          ...(cambios.name !== undefined ? { name: cambios.name } : {}),
          ...(cambios.email !== undefined ? { email: cambios.email } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.user.id, objetivo.userId));
    }
    if (cambios.password !== undefined) {
      const hash = await hashPassword(cambios.password);
      if (cred) {
        await tx
          .update(schema.account)
          .set({ password: hash, updatedAt: new Date() })
          .where(eq(schema.account.id, cred.id));
      } else {
        await tx.insert(schema.account).values({
          id: newId("account"),
          accountId: objetivo.userId,
          providerId: "credential",
          userId: objetivo.userId,
          password: hash,
        });
      }
      // Contraseña restablecida por el propietario: fuera las sesiones abiertas
      // de esa cuenta. La propia se conserva (quien la cambia sigue dentro).
      if (!propia) await tx.delete(schema.session).where(eq(schema.session.userId, objetivo.userId));
    }
  });
  return { ok: true };
}

export async function quitarMiembro(
  actor: { userId: string; organizationId: string; role: string },
  memberId: string
): Promise<{ ok: true } | { ok: false; error: ErrorEquipo }> {
  const objetivo = await miembro(actor.organizationId, memberId);
  const regla = reglaDeBaja(actor, objetivo);
  if (regla || !objetivo) return { ok: false, error: regla ?? { status: 404, code: "not_found", message: "No encontrado" } };
  // Borra la cuenta: en cascada sus sesiones, credencial, membresía, llaves
  // y fijados; sus notas y movimientos del pipeline quedan sin autor.
  await getDb().delete(schema.user).where(eq(schema.user.id, objetivo.userId));
  return { ok: true };
}
