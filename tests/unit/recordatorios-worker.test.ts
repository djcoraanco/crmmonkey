import { describe, expect, it } from "vitest";
import { SendError } from "@/server/inbox/send";
import {
  barridoRecordatorios,
  ENVIANDO_VENCE_MS,
  type ContextoDeEnvio,
  type PuertoRecordatorios,
  type Retenido,
} from "@/server/recordatorios/worker";

/**
 * 080 — El barrido de los recordatorios retenidos: a su hora salen, salvo que
 * el cliente haya escrito, la IA esté en pausa o el canal no lo admita; y
 * nunca sale dos veces.
 */

type Fila = Retenido & {
  sendAt: Date;
  status: "pendiente" | "enviando" | "enviado" | "descartado";
  motivo: string | null;
  updatedAt: Date;
};

const RETENIDO_EN = new Date("2026-12-10T07:12:00Z"); // 3:12 a. m. en Santo Domingo
const A_LAS_8 = new Date("2026-12-10T12:00:00Z");

function puertoEnMemoria(opts: {
  filas: Fila[];
  ctx?: Partial<ContextoDeEnvio> | null;
  falla?: SendError | Error;
}) {
  const enviados: string[] = [];
  const ctxBase: ContextoDeEnvio = {
    aiEnabled: true,
    handoffAt: null,
    lastInboundAt: new Date("2026-12-10T03:00:00Z"),
    isTest: false,
    agenteEncendido: true,
  };
  const puerto: PuertoRecordatorios = {
    async descartarInterrumpidos(antesDe, now) {
      for (const f of opts.filas) {
        if (f.status === "enviando" && f.updatedAt < antesDe) {
          Object.assign(f, { status: "descartado", motivo: "interrumpido", updatedAt: now });
        }
      }
    },
    async tomarVencidos(now, n) {
      const v = opts.filas.filter((f) => f.status === "pendiente" && f.sendAt <= now).slice(0, n);
      for (const f of v) Object.assign(f, { status: "enviando", updatedAt: now });
      return v;
    },
    async contexto() {
      return opts.ctx === null ? null : { ...ctxBase, ...opts.ctx };
    },
    async enviar(r) {
      if (opts.falla) throw opts.falla;
      enviados.push(r.texto);
    },
    async cerrar(r, status, motivo, now) {
      Object.assign(opts.filas.find((f) => f.id === r.id)!, { status, motivo, updatedAt: now });
    },
  };
  return { puerto, enviados };
}

function fila(extra: Partial<Fila> = {}): Fila {
  return {
    id: "hfu_1",
    organizationId: "org_1",
    conversationId: "cv_1",
    texto: "Buen día, pudo pensarlo?",
    createdAt: RETENIDO_EN,
    sendAt: A_LAS_8,
    status: "pendiente",
    motivo: null,
    updatedAt: RETENIDO_EN,
    ...extra,
  };
}

describe("barridoRecordatorios", () => {
  it("antes de su hora no hace nada; a su hora lo envía una sola vez", async () => {
    const filas = [fila()];
    const { puerto, enviados } = puertoEnMemoria({ filas });
    await barridoRecordatorios(new Date("2026-12-10T11:59:00Z"), puerto);
    expect(enviados).toEqual([]);
    expect(filas[0]!.status).toBe("pendiente");

    await barridoRecordatorios(new Date("2026-12-10T12:00:30Z"), puerto);
    await barridoRecordatorios(new Date("2026-12-10T12:01:30Z"), puerto);
    expect(enviados).toEqual(["Buen día, pudo pensarlo?"]);
    expect(filas[0]).toMatchObject({ status: "enviado", motivo: null });
  });

  it("si el cliente escribió mientras tanto, se descarta", async () => {
    const filas = [fila()];
    const { puerto, enviados } = puertoEnMemoria({
      filas,
      ctx: { lastInboundAt: new Date("2026-12-10T10:30:00Z") },
    });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(enviados).toEqual([]);
    expect(filas[0]).toMatchObject({ status: "descartado", motivo: "cliente_escribio" });
  });

  it("si un humano tomó la conversación, se descarta", async () => {
    const filas = [fila()];
    const { puerto, enviados } = puertoEnMemoria({ filas, ctx: { aiEnabled: false } });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(enviados).toEqual([]);
    expect(filas[0]).toMatchObject({ status: "descartado", motivo: "ia_pausada" });
  });

  it("si la ventana del canal ya cerró, se descarta con ese motivo y no se reintenta", async () => {
    const filas = [fila()];
    const { puerto } = puertoEnMemoria({ filas, falla: new SendError("window_closed", "cerrada") });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(filas[0]).toMatchObject({ status: "descartado", motivo: "window_closed" });
  });

  it("un error inesperado no tumba el barrido: esa fila se descarta y las demás siguen", async () => {
    const filas = [fila(), fila({ id: "hfu_2", conversationId: "cv_2" })];
    const { puerto } = puertoEnMemoria({ filas, falla: new Error("boom") });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(filas.map((f) => f.status)).toEqual(["descartado", "descartado"]);
    expect(filas[0]!.motivo).toBe("error");
  });

  it("lo que quedó «enviando» tras un reinicio se descarta, no se repite", async () => {
    const filas = [fila({ status: "enviando", updatedAt: new Date(A_LAS_8.getTime() - ENVIANDO_VENCE_MS - 1) })];
    const { puerto, enviados } = puertoEnMemoria({ filas });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(enviados).toEqual([]);
    expect(filas[0]).toMatchObject({ status: "descartado", motivo: "interrumpido" });
  });

  it("sin la conversación (se eliminó), se descarta", async () => {
    const filas = [fila()];
    const { puerto } = puertoEnMemoria({ filas, ctx: null });
    await barridoRecordatorios(A_LAS_8, puerto);
    expect(filas[0]).toMatchObject({ status: "descartado", motivo: "sin_conversacion" });
  });
});
