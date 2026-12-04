import { describe, expect, it } from "vitest";
import {
  claveDeEtiqueta,
  customFieldInputSchema,
  formatearValor,
  validarValor,
  validarValores,
  type CustomFieldDto,
} from "@/lib/custom-fields";
import {
  COLUMNAS_BASE,
  documentoPdf,
  libroExcel,
  nombreArchivo,
  tablaDeContactos,
} from "@/lib/contacts-export";
import { etiquetasDeTexto, normalizarEtiquetas } from "@/lib/contact-extras";
import type { ContactDto } from "@/lib/types";

/** Campos personalizados y exportación de Contactos (Excel / PDF). */

function campo(p: Partial<CustomFieldDto>): CustomFieldDto {
  return {
    id: "cf_1",
    targetEntity: "contact",
    key: "campo",
    label: "Campo",
    fieldType: "text",
    options: [],
    required: false,
    position: 0,
    ...p,
  };
}

const MEDIDA = campo({ id: "cf_m", key: "medida", label: "Medida (cm)", fieldType: "number", position: 1 });
const MATERIAL = campo({
  id: "cf_mat",
  key: "material",
  label: "Material",
  fieldType: "select",
  options: ["Acrílico", "Neón LED"],
  required: true,
  position: 0,
});
const ANTICIPO = campo({ id: "cf_a", key: "anticipo", label: "Anticipo", fieldType: "currency", position: 2 });
const FECHA = campo({ id: "cf_f", key: "evento", label: "Evento", fieldType: "date", position: 3 });
const URGENTE = campo({ id: "cf_u", key: "urgente", label: "Urgente", fieldType: "boolean", position: 4 });
const EXTRAS = campo({
  id: "cf_x",
  key: "extras",
  label: "Extras",
  fieldType: "multiselect",
  options: ["Instalación", "Diseño"],
  position: 5,
});

describe("campos personalizados", () => {
  it("la clave sale de la etiqueta, sin acentos ni símbolos", () => {
    expect(claveDeEtiqueta("Medida del letrero (cm)")).toBe("medida_del_letrero_cm");
    expect(claveDeEtiqueta("¿Ubicación?")).toBe("ubicacion");
    expect(claveDeEtiqueta("!!!")).toBe("campo");
  });

  it("una lista sin opciones no se puede crear", () => {
    expect(customFieldInputSchema.safeParse({ label: "Material", fieldType: "select", options: [] }).success).toBe(false);
    const ok = customFieldInputSchema.parse({ label: "Material", fieldType: "select", options: ["A", "A", "B"] });
    expect(ok.options).toEqual(["A", "B"]);
    expect(ok.key).toBe("material");
  });

  it("valida cada tipo y normaliza lo que manda un formulario", () => {
    expect(validarValor(MEDIDA, "12,5")).toEqual({ ok: true, value: 12.5 });
    expect(validarValor(MEDIDA, "abc").ok).toBe(false);
    expect(validarValor(ANTICIPO, 150_050)).toEqual({ ok: true, value: 150_050 });
    expect(validarValor(ANTICIPO, 10.5).ok).toBe(false);
    expect(validarValor(FECHA, "2026-12-04")).toEqual({ ok: true, value: "2026-12-04" });
    expect(validarValor(FECHA, "04/12/2026").ok).toBe(false);
    expect(validarValor(URGENTE, "sí")).toEqual({ ok: true, value: true });
    expect(validarValor(MATERIAL, "Madera").ok).toBe(false);
    expect(validarValor(EXTRAS, ["Diseño", "Diseño"])).toEqual({ ok: true, value: ["Diseño"] });
    expect(validarValor(MEDIDA, "")).toEqual({ ok: true, value: null });
  });

  it("rechaza claves desconocidas y exige obligatorios en el alta", () => {
    const campos = [MATERIAL, MEDIDA];
    const r = validarValores(campos, { medida: 10, inventado: "x" }, true);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toContain("Campo desconocido: inventado");
      expect(r.errors).toContain("Material es obligatorio");
    }
    expect(validarValores(campos, { medida: 10 }, false).ok).toBe(true);
  });

  it("formatea para pantalla y exportación", () => {
    expect(formatearValor(URGENTE, true)).toBe("Sí");
    expect(formatearValor(FECHA, "2026-12-04")).toBe("04/12/2026");
    expect(formatearValor(EXTRAS, ["A", "B"])).toBe("A, B");
    expect(formatearValor(ANTICIPO, 150_050, "MXN")).toContain("1,500.50");
    expect(formatearValor(MEDIDA, null)).toBe("");
  });
});

describe("etiquetas", () => {
  it("se separan por coma, sin vacíos ni duplicados (sin importar mayúsculas)", () => {
    expect(etiquetasDeTexto("neón, Urgente, NEÓN,  ,  sucursal   centro")).toEqual(["neón", "Urgente", "sucursal centro"]);
    expect(normalizarEtiquetas(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(20);
  });
});

const CONTACTOS: ContactDto[] = [
  {
    id: "ct_1",
    name: "Ferretería La Central",
    phone: "5215550001234",
    channel: "instagram",
    stageName: "Cotización enviada",
    tags: ["neón", "urgente"],
    source: { value: "anuncio", source: "capturada" },
    amountCents: 1_250_050,
    currency: "MXN",
    lastMessageAt: "2026-12-04T15:30:00.000Z",
    customFields: { material: "Acrílico", medida: 120, extras: ["Instalación"] },
  } as unknown as ContactDto,
  { id: "ct_2", name: "Sin datos", phone: null } as unknown as ContactDto,
];

describe("exportación de Contactos", () => {
  const campos = [MEDIDA, MATERIAL, EXTRAS];

  it("columnas base + un campo personalizado por columna, en su orden", () => {
    const t = tablaDeContactos(CONTACTOS, campos, { currency: "MXN", timeZone: "America/Mexico_City" });
    expect(t.encabezados).toEqual([...COLUMNAS_BASE, "Material", "Medida (cm)", "Extras"]);
    expect(t.filas).toHaveLength(2);
    const [f] = t.filas;
    expect(f?.[0]).toBe("Ferretería La Central");
    expect(f?.[2]).toBe("Instagram");
    expect(f?.[4]).toBe("neón, urgente");
    expect(f?.[5]).toBe("Anuncio");
    expect(f?.[6]).toContain("12,500.50");
    expect(f?.[7]).toContain("04/12/2026");
    expect(f?.slice(-3)).toEqual(["Acrílico", "120", "Instalación"]);
  });

  it("solo exporta lo que recibe (la lista ya filtrada) y rellena vacíos", () => {
    const t = tablaDeContactos([CONTACTOS[1]!], campos);
    expect(t.filas).toHaveLength(1);
    expect(t.filas[0]?.length).toBe(t.encabezados.length);
    expect(t.filas[0]?.[2]).toBe("WhatsApp");
  });

  it("nombre del archivo a partir de la marca", () => {
    const d = new Date("2026-12-04T12:00:00Z");
    expect(nombreArchivo("Mi CRM", "xlsx", d)).toBe("mi-crm-contactos-2026-12-04.xlsx");
    expect(nombreArchivo("Señalética & Más", "pdf", d)).toBe("senaletica-mas-contactos-2026-12-04.pdf");
  });

  it("genera un .xlsx válido (zip PK) con la hoja Contactos", async () => {
    const t = tablaDeContactos(CONTACTOS, campos);
    const bytes = await libroExcel(t, "Mi CRM");
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const XLSX = await import("xlsx");
    const libro = XLSX.read(bytes, { type: "array" });
    expect(libro.SheetNames).toEqual(["Contactos"]);
    const filas = XLSX.utils.sheet_to_json<string[]>(libro.Sheets.Contactos!, { header: 1 });
    expect(filas[0]).toEqual(t.encabezados);
    expect(filas).toHaveLength(3);
  });

  it("genera un PDF válido", async () => {
    const bytes = await documentoPdf(tablaDeContactos(CONTACTOS, campos), "Mi CRM", new Date("2026-12-04T12:00:00Z"));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
