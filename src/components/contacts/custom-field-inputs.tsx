"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ordenarCampos,
  type CustomFieldDto,
  type CustomValues,
} from "@/lib/custom-fields";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { Input } from "@/components/ui/input";

/**
 * Campos personalizados de contactos en los formularios (Nuevo
 * contacto, Editar contacto, panel de la Bandeja). Se dibujan según su tipo a
 * partir de las definiciones de `/api/custom-fields`.
 */

/** Las definiciones, cargadas una vez; `reload` tras editarlas. */
export function useCustomFields() {
  const [fields, setFields] = useState<CustomFieldDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [puedeEditar, setPuedeEditar] = useState(false);
  const reload = useCallback(async () => {
    const res = await fetch("/api/custom-fields").catch(() => null);
    if (res?.ok) {
      const data = (await res.json()) as { fields: CustomFieldDto[]; puedeEditar?: boolean };
      setFields(ordenarCampos(data.fields));
      setPuedeEditar(data.puedeEditar === true);
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { fields, loaded, puedeEditar, reload };
}

/** ¿Faltan obligatorios? Para deshabilitar el botón de guardar. */
export function faltanObligatorios(fields: CustomFieldDto[], values: CustomValues): string[] {
  return fields
    .filter((f) => {
      if (!f.required) return false;
      const v = values[f.key];
      return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
    })
    .map((f) => f.label);
}

const control = "h-9 w-full rounded-md border border-input bg-card px-2 text-sm";

export function CustomFieldInputs({
  fields,
  values,
  onChange,
  currency = "MXN",
  idPrefix = "cf",
}: {
  fields: CustomFieldDto[];
  values: CustomValues;
  onChange: (key: string, value: unknown) => void;
  currency?: string;
  idPrefix?: string;
}) {
  if (fields.length === 0) return null;
  return (
    <div className="space-y-3">
      {fields.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        return (
          <div key={f.id} className="space-y-1.5">
            {f.fieldType !== "boolean" && (
              <label className="text-sm font-medium" htmlFor={id}>
                {f.label}
                {f.required && <span className="text-danger-text"> *</span>}
              </label>
            )}
            <CampoInput
              id={id}
              field={f}
              value={values[f.key]}
              currency={currency}
              onChange={(v) => onChange(f.key, v)}
            />
          </div>
        );
      })}
    </div>
  );
}

function CampoInput({
  id,
  field,
  value,
  currency,
  onChange,
}: {
  id: string;
  field: CustomFieldDto;
  value: unknown;
  currency: string;
  onChange: (v: unknown) => void;
}) {
  switch (field.fieldType) {
    case "text":
      return <Input id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return (
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          value={typeof value === "number" || typeof value === "string" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
        />
      );
    case "currency":
      return <MonedaInput id={id} value={value} currency={currency} onChange={onChange} />;
    case "date":
      return (
        <Input
          id={id}
          type="date"
          value={typeof value === "string" ? value.slice(0, 10) : ""}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    case "boolean":
      return (
        <label className="flex items-center gap-2 text-sm font-medium" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
            className="accent-primary"
          />
          {field.label}
          {field.required && <span className="text-danger-text"> *</span>}
        </label>
      );
    case "select":
      return (
        <select
          id={id}
          className={control}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">— Sin elegir —</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "multiselect": {
      const elegidas = Array.isArray(value) ? value.map(String) : [];
      return (
        <div id={id} className="flex flex-wrap gap-1.5" role="group" aria-label={field.label}>
          {field.options.map((o) => {
            const on = elegidas.includes(o);
            return (
              <button
                key={o}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? elegidas.filter((x) => x !== o) : [...elegidas, o])}
                className={
                  on
                    ? "rounded-full border border-primary bg-brand-tint px-2.5 py-1 text-xs font-semibold text-brand-text"
                    : "rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
                }
              >
                {o}
              </button>
            );
          })}
        </div>
      );
    }
  }
}

/** Monto en texto («1,250.50») ↔ centavos enteros en el valor. */
function MonedaInput({
  id,
  value,
  currency,
  onChange,
}: {
  id: string;
  value: unknown;
  currency: string;
  onChange: (v: unknown) => void;
}) {
  const [texto, setTexto] = useState(() =>
    typeof value === "number" ? (value / 100).toFixed(2) : ""
  );
  const centavos = parseMoneyToCents(texto);
  return (
    <div>
      <Input
        id={id}
        inputMode="decimal"
        placeholder="0.00"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          const c = parseMoneyToCents(e.target.value);
          onChange(e.target.value.trim() === "" ? null : c);
        }}
      />
      {texto.trim() !== "" && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          {centavos == null ? "Monto no válido" : formatMoneyCents(centavos, currency)}
        </p>
      )}
    </div>
  );
}
