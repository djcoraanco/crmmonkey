import { describe, expect, it } from "vitest";
import type { CustomFieldDto } from "@/lib/custom-fields";
import { fichaACampos } from "@/lib/ficha-a-campos";

function campo(key: string, fieldType: CustomFieldDto["fieldType"], options: string[] = []): CustomFieldDto {
  return { id: `cf_${key}`, targetEntity: "contact", key, label: key, fieldType, options, required: false, position: 0 };
}

const campos = [
  campo("objetivo", "multiselect", ["Bajar de peso", "Ganar masa muscular", "Tonificar", "Mejorar la condición física"]),
  campo("nivel", "select", ["Entrena actualmente", "Desde cero", "Entrenó antes, inactivo"]),
  campo("horario_preferido", "select", ["Mañana", "Mediodía", "Tarde/noche", "Sin definir"]),
  campo("objecion_de_presupuesto", "boolean"),
  campo("notas", "text"),
];

describe("fichaACampos", () => {
  it("copia lo que coincide, con la opción exacta aunque venga en minúsculas o sin acentos", () => {
    expect(
      fichaACampos(campos, {
        nivel: "desde cero",
        horario_preferido: "mediodia",
        objecion_de_presupuesto: "sí",
        notas: "Viene con su pareja",
      })
    ).toEqual({
      nivel: "Desde cero",
      horario_preferido: "Mediodía",
      objecion_de_presupuesto: true,
      notas: "Viene con su pareja",
    });
  });

  it("una lista acepta varias opciones separadas por coma o «y»", () => {
    expect(fichaACampos(campos, { objetivo: "bajar de peso y tonificar" })).toEqual({
      objetivo: ["Bajar de peso", "Tonificar"],
    });
    expect(fichaACampos(campos, { objetivo: "Bajar de peso, Ganar masa muscular" })).toEqual({
      objetivo: ["Bajar de peso", "Ganar masa muscular"],
    });
  });

  it("una opción con coma se reconoce entera", () => {
    expect(fichaACampos(campos, { nivel: "Entrenó antes, inactivo" })).toEqual({ nivel: "Entrenó antes, inactivo" });
  });

  it("acepta la clave escrita de otra forma y null borra", () => {
    expect(fichaACampos(campos, { "Horario preferido": "Tarde/noche", nivel: null })).toEqual({
      horario_preferido: "Tarde/noche",
      nivel: null,
    });
  });

  it("ignora en silencio lo que no encaja o no es de ningún campo", () => {
    expect(fichaACampos(campos, { nivel: "intermedio", objetivo: "correr un maratón", cita: "sábado 11" })).toEqual({});
  });
});
