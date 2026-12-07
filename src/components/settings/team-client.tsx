"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2, UserPlus } from "lucide-react";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Member = {
  id: string;
  role: string;
  name: string;
  email: string;
  isSelf?: boolean;
  createdAt: string;
};

function generarClave(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(14);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function mensajeDeError(res: Response | null, fallback: string): Promise<string> {
  const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
  return data?.error?.message ?? fallback;
}

export function TeamClient() {
  const [members, setMembers] = useState<Member[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/team").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { members: Member[]; canManage?: boolean };
    setMembers(data.members);
    setCanManage(Boolean(data.canManage));
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  function generatePassword() {
    setTempPassword(generarClave());
  }

  async function quitar(m: Member) {
    setAviso(null);
    const res = await fetch(`/api/settings/team/${m.id}`, { method: "DELETE" }).catch(() => null);
    setQuitando(null);
    if (!res?.ok) {
      setAviso(await mensajeDeError(res, "No se pudo quitar la cuenta"));
      return;
    }
    setAviso(`Se quitó la cuenta de ${m.name}.`);
    void refetch();
  }

  async function create() {
    setSaving(true);
    setError(null);
    setCreated(null);
    const res = await fetch("/api/settings/team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: tempPassword }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo crear la cuenta");
      return;
    }
    setCreated({ email, password: tempPassword });
    setName("");
    setEmail("");
    setTempPassword("");
    void refetch();
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Crear cuenta de equipo</CardTitle>
          <CardDescription>
            Sin correos ni invitaciones: comparte tú mismo la contraseña
            temporal con tu compañero (se muestra UNA sola vez).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="team-name">Nombre</Label>
              <Input
                id="team-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-email">Correo</Label>
              <Input
                id="team-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="team-password">Contraseña temporal</Label>
            <div className="flex gap-2">
              <Input
                id="team-password"
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="mínimo 8 caracteres"
              />
              <Button variant="outline" onClick={generatePassword}>
                Generar
              </Button>
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {created && (
            <div className="rounded-md border border-success-soft bg-success-tint p-3 text-sm">
              <p className="font-medium text-success-text">Cuenta creada ✓</p>
              <p className="mt-1 text-success-text opacity-90">
                Comparte estos datos ahora (no se volverán a mostrar):
                <br />
                <code>{created.email}</code> · contraseña{" "}
                <code>{created.password}</code>
              </p>
            </div>
          )}
          <Button
            disabled={
              saving || !name.trim() || !email.trim() || tempPassword.length < 8
            }
            onClick={() => void create()}
          >
            <UserPlus className="h-4 w-4" />
            {saving ? "Creando…" : "Crear cuenta"}
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Miembros
        </p>
        {aviso && (
          <p className="text-sm text-foreground" role="status">
            {aviso}
          </p>
        )}
        {members.map((m) => (
          <div key={m.id} className="rounded-lg border bg-card px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <ContactAvatar name={m.name} seed={m.id} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.name}
                  {m.isSelf && <span className="text-muted"> (tú)</span>}
                </p>
                <p className="text-xs text-muted-foreground">{m.email}</p>
              </div>
              <Badge variant={m.role === "owner" ? "default" : "secondary"}>
                {m.role === "owner" ? "Propietario" : m.role === "admin" ? "Administrador" : "Miembro"}
              </Badge>
              {canManage && (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQuitando(null);
                      setEditando(editando === m.id ? null : m.id);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
                    Editar
                  </Button>
                  {!m.isSelf && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditando(null);
                        setQuitando(quitando === m.id ? null : m.id);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                      Quitar
                    </Button>
                  )}
                </div>
              )}
            </div>
            {quitando === m.id && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-destructive p-3 text-sm">
                <p className="flex-1">
                  Se borrará la cuenta de <strong>{m.name}</strong> ({m.email}) y ya no podrá entrar. Sus notas y
                  movimientos quedan, sin autor. No se puede deshacer.
                </p>
                <Button size="sm" variant="destructive" onClick={() => void quitar(m)}>
                  Quitar cuenta
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setQuitando(null)}>
                  Cancelar
                </Button>
              </div>
            )}
            {editando === m.id && (
              <EditarCuenta
                member={m}
                onCancel={() => setEditando(null)}
                onSaved={(msg) => {
                  setEditando(null);
                  setAviso(msg);
                  void refetch();
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function EditarCuenta({
  member,
  onCancel,
  onSaved,
}: {
  member: Member;
  onCancel: () => void;
  onSaved: (mensaje: string) => void;
}) {
  const [name, setName] = useState(member.name);
  const [email, setEmail] = useState(member.email);
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cambiaNombre = name.trim() !== member.name;
  const cambiaCorreo = email.trim().toLowerCase() !== member.email.toLowerCase();
  const cambiaClave = password.length > 0;
  const pideActual = Boolean(member.isSelf) && (cambiaCorreo || cambiaClave);
  const id = `edit-${member.id}`;

  async function guardar() {
    setSaving(true);
    setError(null);
    const body = {
      ...(cambiaNombre ? { name: name.trim() } : {}),
      ...(cambiaCorreo ? { email: email.trim() } : {}),
      ...(cambiaClave ? { password } : {}),
      ...(pideActual ? { currentPassword } : {}),
    };
    const res = await fetch(`/api/settings/team/${member.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      setError(await mensajeDeError(res, "No se pudo guardar"));
      return;
    }
    onSaved(
      cambiaClave && !member.isSelf
        ? `Listo. Nueva contraseña de ${email.trim()}: ${password} (compártela ahora; sus sesiones abiertas se cerraron).`
        : "Cambios guardados."
    );
  }

  return (
    <div className="mt-3 space-y-3 border-t pt-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-name`}>Nombre</Label>
          <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-email`}>Correo</Label>
          <Input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-password`}>Nueva contraseña (opcional)</Label>
        <div className="flex gap-2">
          <Input
            id={`${id}-password`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="déjala vacía para no cambiarla"
          />
          <Button variant="outline" onClick={() => setPassword(generarClave())}>
            Generar
          </Button>
        </div>
      </div>
      {pideActual && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-current`}>Tu contraseña actual</Label>
          <Input
            id={`${id}-current`}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
      )}
      {member.isSelf && member.role === "owner" && (
        <p className="text-[13px] text-muted">
          El correo y la contraseña que pongas aquí se respetan aunque el servidor tenga otros en SUPERADMIN_EMAIL y
          SUPERADMIN_PASSWORD; solo cambian si alguien cambia esas variables.
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={
            saving ||
            !name.trim() ||
            !email.trim() ||
            (cambiaClave && password.length < 8) ||
            (pideActual && !currentPassword) ||
            !(cambiaNombre || cambiaCorreo || cambiaClave)
          }
          onClick={() => void guardar()}
        >
          {saving ? "Guardando…" : "Guardar"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
