import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { claveDeEtiqueta } from "@/lib/custom-fields";
import { leerConfigInstancia } from "@/server/instancia/config";

/** La plantilla para un cliente nuevo: válida y con prompt y campos de acuerdo. */
describe("config/instancia.example.json", () => {
  const dir = path.resolve(import.meta.dirname, "../../config");
  const r = leerConfigInstancia(JSON.parse(readFileSync(path.join(dir, "instancia.example.json"), "utf8")), (f) =>
    readFileSync(path.join(dir, f), "utf8")
  );
  if (!r.ok) throw new Error(r.errores.join("; "));
  const c = r.config;
  const prompt = c.agente?.instructions ?? "";

  it("trae horas de recordatorio y el paso de pedir correo y WhatsApp", () => {
    expect(c.agente?.followUpTimes).toEqual(["08:00", "14:00", "18:00"]);
    expect(prompt).toContain("me comparte su correo electrónico y su número de WhatsApp?");
  });

  it("cada clave de la ficha tiene su campo (cita la lleva la agenda)", () => {
    const ficha = prompt.slice(prompt.indexOf("**Ficha del lead:**"), prompt.indexOf("**Etapas:**"));
    const claves = ficha
      .split("\n")
      .filter((l) => l.startsWith("  - "))
      .flatMap((l) => [...l.split(":")[0]!.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]!))
      .filter((k) => k !== "cita");
    const campos = c.campos.map((f) => claveDeEtiqueta(f.label));
    expect(claves).toContain("whatsapp");
    for (const k of claves) expect(campos).toContain(k);
  });
});
