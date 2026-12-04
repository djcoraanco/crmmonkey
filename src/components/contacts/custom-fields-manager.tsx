"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import {
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  type CustomFieldDto,
  type FieldType,
} from "@/lib/custom-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * «Campos personalizados»: definir qué datos extra se capturan de
 * cada contacto (medida del letrero, tipo de material, fecha de evento…).
 * Sin límite de campos. Borrar un campo borra sus valores (se avisa).
 */
export function CustomFieldsManager({
  fields,
  puedeEditar,
  onClose,
  onChanged,
}: {
  fields: CustomFieldDto[];
  puedeEditar: boolean;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [editando, setEditando] = useState<CustomFieldDto | "nuevo" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function llamar(url: string, init: RequestInit): Promise<boolean> {
    setError(null);
    const res = await fetch(url, {
      ...init,
      headers: { "content-type": "application/json" },
    }).catch(() => null);
    if (!res) {
      setError("Sin conexión. Intenta de nuevo.");
      return false;
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar");
      return false;
    }
    await onChanged();
    return true;
  }

  async function mover(i: number, delta: -1 | 1) {
    const a = fields[i];
    const b = fields[i + delta];
    if (!a || !b) return;
    // Posiciones explícitas por índice: así un empate previo no atora el orden.
    await Promise.all(
      fields.map((f, idx) => {
        const pos = idx === i ? i + delta : idx === i + delta ? i : idx;
        return f.position === pos
          ? null
          : fetch(`/api/custom-fields/${f.id}`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ position: pos }),
            }).catch(() => null);
      })
    );
    await onChanged();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Campos personalizados"
        className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-popover p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h3 className="font-semibold">Campos personalizados</h3>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cerrar
          </Button>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Datos extra de cada contacto. Aparecen en Nuevo contacto, Editar, el
          panel de la Bandeja y en las descargas de Excel y PDF.
        </p>

        {editando ? (
          <FieldForm
            inicial={editando === "nuevo" ? null : editando}
            onCancel={() => setEditando(null)}
            onSave={async (body) => {
              const ok =
                editando === "nuevo"
                  ? await llamar("/api/custom-fields", { method: "POST", body: JSON.stringify(body) })
                  : await llamar(`/api/custom-fields/${editando.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ label: body.label, options: body.options, required: body.required }),
                    });
              if (ok) setEditando(null);
            }}
          />
        ) : (
          <>
            {fields.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                Aún no hay campos. Crea el primero: por ejemplo «Medida del letrero».
              </p>
            ) : (
              <ul className="space-y-2">
                {fields.map((f, i) => (
                  <li key={f.id} className="flex items-center gap-2 rounded-md border bg-card px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {f.label}
                        {f.required && <span className="text-danger-text"> *</span>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {FIELD_TYPE_LABELS[f.fieldType]}
                        {f.options.length > 0 ? ` · ${f.options.join(", ")}` : ""}
                      </p>
                    </div>
                    <Badge variant="outline" className="hidden font-mono sm:inline-flex">
                      {f.key}
                    </Badge>
                    {puedeEditar && (
                      <div className="flex shrink-0 items-center">
                        <Button variant="ghost" size="icon" aria-label="Subir" disabled={i === 0} onClick={() => void mover(i, -1)}>
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Bajar"
                          disabled={i === fields.length - 1}
                          onClick={() => void mover(i, 1)}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Editar ${f.label}`} onClick={() => setEditando(f)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Borrar ${f.label}`}
                          onClick={() => {
                            if (!window.confirm(`¿Borrar «${f.label}»? Se borran también sus valores en todos los contactos.`)) return;
                            void llamar(`/api/custom-fields/${f.id}`, { method: "DELETE" });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {puedeEditar ? (
              <Button className="mt-4" size="sm" onClick={() => setEditando("nuevo")}>
                <Plus className="mr-1.5 h-4 w-4" />
                Nuevo campo
              </Button>
            ) : (
              <p className="mt-4 text-xs text-muted-foreground">
                Solo quien administra puede crear o editar campos.
              </p>
            )}
          </>
        )}
        {error && <p className="mt-3 text-xs text-danger-text">{error}</p>}
      </div>
    </div>
  );
}

function FieldForm({
  inicial,
  onCancel,
  onSave,
}: {
  inicial: CustomFieldDto | null;
  onCancel: () => void;
  onSave: (body: { label: string; fieldType: FieldType; options: string[]; required: boolean }) => Promise<void>;
}) {
  const [label, setLabel] = useState(inicial?.label ?? "");
  const [fieldType, setFieldType] = useState<FieldType>(inicial?.fieldType ?? "text");
  const [opciones, setOpciones] = useState((inicial?.options ?? []).join("\n"));
  const [required, setRequired] = useState(inicial?.required ?? false);
  const [saving, setSaving] = useState(false);
  const esLista = fieldType === "select" || fieldType === "multiselect";
  const options = opciones
    .split(/\n|,/)
    .map((o) => o.trim())
    .filter(Boolean);
  const listo = label.trim().length > 0 && (!esLista || options.length > 0);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="cf-label">
          Etiqueta
        </label>
        <Input id="cf-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Medida del letrero (cm)" />
      </div>
      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="cf-type">
          Tipo
        </label>
        <select
          id="cf-type"
          value={fieldType}
          disabled={inicial !== null}
          onChange={(e) => setFieldType(e.target.value as FieldType)}
          className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm disabled:opacity-70"
        >
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        {inicial && (
          <p className="text-[11px] text-muted-foreground">
            El tipo no cambia una vez creado (los valores guardados dependen de él).
          </p>
        )}
      </div>
      {esLista && (
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="cf-options">
            Opciones (una por renglón)
          </label>
          <Textarea
            id="cf-options"
            rows={4}
            value={opciones}
            onChange={(e) => setOpciones(e.target.value)}
            placeholder={"Acrílico\nNeón LED\nLetras corpóreas"}
          />
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} className="accent-primary" />
        Obligatorio al crear un contacto
      </label>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button
          disabled={!listo || saving}
          onClick={async () => {
            setSaving(true);
            await onSave({ label: label.trim(), fieldType, options: esLista ? options : [], required });
            setSaving(false);
          }}
        >
          {saving ? "Guardando…" : "Guardar campo"}
        </Button>
      </div>
    </div>
  );
}
