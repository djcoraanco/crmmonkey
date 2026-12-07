import { claveDeEtiqueta, validarValor, type CustomFieldDto, type CustomValues } from "@/lib/custom-fields";

/**
 * La Ficha del agente también llena los Campos personalizados.
 *
 * Cuando una clave de la ficha coincide con la de un campo del contacto
 * («objetivo» ↔ campo «Objetivo»), su valor se copia al campo, convertido a
 * su tipo. Tolerante como la ficha: del otro lado hay un LLM, así que
 * «desde cero» encuentra la opción «Desde cero», «Bajar de peso y tonificar»
 * marca las dos opciones de una lista, y lo que no encaja se ignora en
 * silencio (el dato sigue en la ficha). `null` borra el campo, como en la
 * ficha. Pura.
 */

/** Para comparar sin mayúsculas, acentos ni espacios de más. */
function plano(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function opcion(opciones: readonly string[], valor: string): string | null {
  const v = plano(valor);
  return opciones.find((o) => plano(o) === v) ?? null;
}

function convertir(campo: CustomFieldDto, valor: string | number | boolean): unknown {
  if (campo.fieldType === "select") {
    return opcion(campo.options, String(valor));
  }
  if (campo.fieldType === "multiselect") {
    const partes = String(valor)
      .split(/\s*(?:,|;|\sy\s|\se\s)\s*/i)
      .map((p) => p.trim())
      .filter(Boolean);
    // Primero el valor entero (una opción puede llevar comas o «y»).
    const entera = opcion(campo.options, String(valor));
    const elegidas = entera ? [entera] : partes.map((p) => opcion(campo.options, p)).filter((o): o is string => !!o);
    return elegidas.length ? [...new Set(elegidas)] : null;
  }
  const r = validarValor(campo, valor);
  return r.ok ? r.value : null;
}

export function fichaACampos(
  campos: readonly CustomFieldDto[],
  ficha: Record<string, string | number | boolean | null>
): CustomValues {
  const porClave = new Map(campos.map((c) => [c.key, c]));
  const out: CustomValues = {};
  for (const [clave, valor] of Object.entries(ficha)) {
    const campo = porClave.get(clave) ?? porClave.get(claveDeEtiqueta(clave));
    if (!campo) continue;
    if (valor === null) {
      out[campo.key] = null;
      continue;
    }
    const v = convertir(campo, valor);
    if (v !== null && v !== undefined) out[campo.key] = v;
  }
  return out;
}
