import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Coolify crea vacía cada variable que el compose menciona. Con `${X-def}`
 * una vacía apaga el módulo o desconecta el agente; en el compose de Coolify
 * tienen que ir con `${X:-def}`.
 */
describe("docker-compose.coolify.yml", () => {
  const compose = readFileSync(path.resolve(import.meta.dirname, "..", "..", "docker-compose.coolify.yml"), "utf8");

  it.each(["CHANNELS", "AGENDA", "ATRIBUCION", "API_V1", "BRAIN_HEALTH_URL", "BRAIN_DISPATCH_URL"])(
    "%s cae a su valor por defecto aunque Coolify la cree vacía",
    (v) => {
      expect(compose).toContain("${" + v + ":-");
      expect(compose).not.toContain("${" + v + "-");
    }
  );

  it("el agente apunta a Nea por la red interna", () => {
    expect(compose).toContain("${BRAIN_DISPATCH_URL:-http://nea:8000/vocero/dispatch}");
    expect(compose).toContain("${BRAIN_HEALTH_URL:-http://nea:8000/health}");
  });
});
