import { z } from "zod";
import { formatMoneyCents } from "@/lib/money";

/**
 * Campos personalizados (lo puro): tipos, validación de un valor
 * según su tipo y cómo se presenta en pantalla y en las exportaciones.
 *
 * Los valores se guardan como JSON en `custom_field_value.value`:
 * text/select/date → string (fecha `YYYY-MM-DD`), number → number,
 * currency → centavos enteros, boolean → boolean, multiselect → string[].
 */

export const FIELD_TYPES = [
  "text",
  "number",
  "currency",
  "date",
  "boolean",
  "select",
  "multiselect",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Texto",
  number: "Número",
  currency: "Moneda",
  date: "Fecha",
  boolean: "Sí / No",
  select: "Lista (una opción)",
  multiselect: "Lista (varias opciones)",
};

export type CustomFieldDto = {
  id: string;
  targetEntity: "contact";
  key: string;
  label: string;
  fieldType: FieldType;
  options: string[];
  required: boolean;
  position: number;
};

/** Valores de un contacto: `{ [fieldKey]: valor }`. */
export type CustomValues = Record<string, unknown>;

/** «Medida del letrero (cm)» → `medida_del_letrero_cm`. */
export function claveDeEtiqueta(label: string): string {
  const k = label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return k || "campo";
}

const opcionesSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(100)
  .transform((ops) => [...new Set(ops)]);

export const customFieldInputSchema = z
  .object({
    label: z.string().trim().min(1, "La etiqueta es obligatoria").max(80),
    key: z
      .string()
      .trim()
      .regex(/^[a-z0-9_]{1,48}$/, "Clave en minúsculas, números y guion bajo")
      .optional(),
    fieldType: z.enum(FIELD_TYPES),
    options: opcionesSchema.default([]),
    required: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if ((v.fieldType === "select" || v.fieldType === "multiselect") && v.options.length === 0) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "Una lista necesita al menos una opción" });
    }
  })
  .transform((v) => ({ ...v, key: v.key ?? claveDeEtiqueta(v.label) }));

export const customFieldPatchSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  options: opcionesSchema.optional(),
  required: z.boolean().optional(),
  position: z.number().int().min(0).max(10_000).optional(),
});

/** Lo que llega de un formulario o de la API para los valores de un contacto. */
export const customValuesSchema = z.record(z.string(), z.unknown());

export type ValidacionValor =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** ¿Está vacío? (null, "", [] o undefined) — vacío borra el valor guardado. */
export function esVacio(v: unknown): boolean {
  return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
}

/**
 * Normaliza y valida un valor según el tipo del campo. Tolerante con lo que
 * manda un formulario («12.5» como texto en un número, «true» en un sí/no).
 */
export function validarValor(field: Pick<CustomFieldDto, "fieldType" | "options" | "label">, raw: unknown): ValidacionValor {
  if (esVacio(raw)) return { ok: true, value: null };
  switch (field.fieldType) {
    case "text": {
      const s = String(raw).trim();
      return s.length > 2000
        ? { ok: false, error: `${field.label}: máximo 2000 caracteres` }
        : { ok: true, value: s || null };
    }
    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw).replace(",", "."));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: `${field.label}: no es un número` };
    }
    case "currency": {
      const n = typeof raw === "number" ? raw : Number(String(raw));
      return Number.isInteger(n) && n >= 0
        ? { ok: true, value: n }
        : { ok: false, error: `${field.label}: monto en centavos enteros` };
    }
    case "date": {
      const s = String(raw).slice(0, 10);
      return FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
        ? { ok: true, value: s }
        : { ok: false, error: `${field.label}: fecha AAAA-MM-DD` };
    }
    case "boolean": {
      if (typeof raw === "boolean") return { ok: true, value: raw };
      const s = String(raw).toLowerCase();
      if (["true", "1", "si", "sí", "yes"].includes(s)) return { ok: true, value: true };
      if (["false", "0", "no"].includes(s)) return { ok: true, value: false };
      return { ok: false, error: `${field.label}: sí o no` };
    }
    case "select": {
      const s = String(raw);
      return field.options.includes(s)
        ? { ok: true, value: s }
        : { ok: false, error: `${field.label}: «${s}» no es una opción` };
    }
    case "multiselect": {
      const arr = Array.isArray(raw) ? raw.map(String) : [String(raw)];
      const fuera = arr.filter((x) => !field.options.includes(x));
      return fuera.length > 0
        ? { ok: false, error: `${field.label}: «${fuera.join(", ")}» no es una opción` }
        : { ok: true, value: [...new Set(arr)] };
    }
  }
}

/**
 * Valida un parche de valores contra las definiciones. Las claves que no son
 * de ningún campo se rechazan (un typo no debe perderse en silencio).
 * `exigirObligatorios`: en el alta, un campo obligatorio vacío es error.
 */
export function validarValores(
  fields: CustomFieldDto[],
  values: CustomValues,
  exigirObligatorios = false
): { ok: true; values: CustomValues } | { ok: false; errors: string[] } {
  const porClave = new Map(fields.map((f) => [f.key, f]));
  const errors: string[] = [];
  const out: CustomValues = {};
  for (const [k, raw] of Object.entries(values)) {
    const f = porClave.get(k);
    if (!f) {
      errors.push(`Campo desconocido: ${k}`);
      continue;
    }
    const r = validarValor(f, raw);
    if (!r.ok) errors.push(r.error);
    else out[k] = r.value;
  }
  if (exigirObligatorios) {
    for (const f of fields) {
      if (f.required && esVacio(out[f.key])) errors.push(`${f.label} es obligatorio`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, values: out };
}

/** El valor como texto para tablas, Excel y PDF. */
export function formatearValor(
  field: Pick<CustomFieldDto, "fieldType">,
  value: unknown,
  currency = "MXN"
): string {
  if (esVacio(value)) return "";
  switch (field.fieldType) {
    case "boolean":
      return value === true ? "Sí" : value === false ? "No" : "";
    case "currency":
      return typeof value === "number" ? (formatMoneyCents(value, currency) ?? "") : "";
    case "multiselect":
      return Array.isArray(value) ? value.map(String).join(", ") : String(value);
    case "date": {
      const s = String(value);
      return FECHA.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s;
    }
    default:
      return String(value);
  }
}

export function ordenarCampos<T extends Pick<CustomFieldDto, "position" | "label">>(fields: T[]): T[] {
  return [...fields].sort((a, b) => a.position - b.position || a.label.localeCompare(b.label, "es"));
}
