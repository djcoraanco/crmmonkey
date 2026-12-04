/**
 * El estado de la ventana de Meta de una conversación, en palabras.
 *
 *  - 24 h abierta: se contesta libre (con lo que le queda).
 *  - Ventana humana 7 d (Instagram/Messenger): pasadas las 24 h solo contesta
 *    una persona, con la etiqueta de agente humano.
 *  - Cerrada: solo plantillas (WhatsApp) o esperar a que el cliente escriba.
 *
 * Pura: la prueban los unitarios.
 */

export type EstadoVentana = {
  tipo: "abierta" | "humana" | "cerrada";
  tono: "ok" | "warn" | "bad";
  texto: string;
  ayuda: string;
};

function restante(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const d = Math.floor(h / 24);
  if (d >= 1) return `${d}d ${h - d * 24}h`;
  if (h > 0) return `${h}h ${totalMin % 60}m`;
  return `${totalMin}m`;
}

export function estadoVentana(c: {
  windowOpen: boolean;
  windowRemainingMs: number;
  humanWindow: { open: boolean; remainingMs: number } | null;
}): EstadoVentana {
  if (c.windowOpen) {
    return {
      tipo: "abierta",
      // Con 2 h o menos, en ámbar: está por cerrar.
      tono: c.windowRemainingMs <= 2 * 3_600_000 ? "warn" : "ok",
      texto: `24h abierta · quedan ${restante(c.windowRemainingMs)}`,
      ayuda: "Ventana de 24 h de Meta: se contesta con texto libre.",
    };
  }
  if (c.humanWindow?.open) {
    return {
      tipo: "humana",
      tono: "warn",
      texto: `Ventana humana 7d · quedan ${restante(c.humanWindow.remainingMs)}`,
      ayuda: "Pasadas las 24 h, solo una persona del equipo puede contestar (etiqueta de agente humano).",
    };
  }
  return {
    tipo: "cerrada",
    tono: "bad",
    texto: "Ventana cerrada",
    ayuda: "Solo plantillas aprobadas, o esperar a que el cliente escriba.",
  };
}
