import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import tailwindConfig from "../../tailwind.config";

/**
 * Contraste AAA del texto secundario. `muted` es TINTA (texto), con
 * #334155 en claro y #cbd5e1 en oscuro: ≥ 7:1 sobre cada superficie del
 * prototipo (--bg, --panel, --panel2). Y nada de modificadores de opacidad
 * (`text-muted/60`) sobre las variables hex: Tailwind 3 no los puede aplicar
 * a un `var()` y el contraste se rompería en silencio.
 */

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const css = readFileSync(path.join(RAIZ, "src/app/globals.css"), "utf8").replace(/\r\n?/g, "\n");

function bloque(inicio: string): string {
  const i = css.indexOf(inicio);
  expect(i, inicio).toBeGreaterThanOrEqual(0);
  const fin = css.indexOf("\n  }", i);
  return css.slice(i, fin);
}

function variable(texto: string, nombre: string): string {
  const m = texto.match(new RegExp(`--${nombre}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  expect(m, `--${nombre}`).not.toBeNull();
  return m![1]!.toLowerCase();
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

const claro = bloque("  :root {");
const oscuro = bloque('  :root[data-theme="dark"] {');

describe("tokens del prototipo", () => {
  it("--muted es #334155 en claro y #cbd5e1 en oscuro", () => {
    expect(variable(claro, "muted")).toBe("#334155");
    expect(variable(oscuro, "muted")).toBe("#cbd5e1");
  });

  it("existen todos los tokens en los dos temas", () => {
    for (const t of ["panel", "panel2", "line", "fg", "muted", "on-accent", "bubble-ai", "wa", "ig", "fb", "ok", "warn", "bad"]) {
      expect(claro, t).toMatch(new RegExp(`--${t}:`));
      expect(oscuro, t).toMatch(new RegExp(`--${t}:`));
    }
  });

  it.each([
    ["claro", claro],
    ["oscuro", oscuro],
  ])("tema %s: --muted y --fg ≥ 7:1 (AAA) sobre --bg, --panel y --panel2", (_n, bloqueTema) => {
    for (const tinta of ["muted", "fg"]) {
      for (const fondo of ["bg", "panel", "panel2"]) {
        const c = contraste(variable(bloqueTema, tinta), variable(bloqueTema, fondo));
        expect(c, `${tinta} sobre ${fondo}`).toBeGreaterThanOrEqual(7);
      }
    }
  });
});

describe("tailwind", () => {
  it("muted.DEFAULT = var(--muted)", () => {
    const colors = (tailwindConfig.theme?.extend?.colors ?? {}) as Record<string, unknown>;
    expect((colors.muted as { DEFAULT?: string }).DEFAULT).toBe("var(--muted)");
  });

  it("ningún componente aplica opacidad a una variable hex del prototipo", () => {
    const prohibido = /\b(?:text|bg|border|ring|fill|stroke)-(?:muted|panel2?|line|fg|on-accent|bubble-ai|wa|ig|fb|ok|warn|bad)\/\d+/;
    const malos: string[] = [];
    const recorrer = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = path.join(dir, n);
        if (statSync(p).isDirectory()) recorrer(p);
        else if (/\.(tsx?|css)$/.test(n) && prohibido.test(readFileSync(p, "utf8"))) malos.push(path.relative(RAIZ, p));
      }
    };
    recorrer(path.join(RAIZ, "src"));
    expect(malos).toEqual([]);
  });
});
