"use client";

import { useState } from "react";
import { Send, UserRound, Users } from "lucide-react";
import type { ConversationDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { estadoVentana } from "@/lib/ventana-meta";

/**
 * Controles de la cabecera del hilo: el indicador de la ventana de
 * Meta, el interruptor «IA responde» y el modo del compositor
 * [Simular cliente | Responder como equipo].
 */

export function IndicadorVentana({ conversation }: { conversation: ConversationDto }) {
  const v = estadoVentana(conversation);
  return (
    <span
      title={v.ayuda}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[11px] font-semibold",
        // Prototipo: abierta = verde sobre el velo del acento; cerrada = borde rojo.
        v.tono === "ok" && "border-transparent bg-brand-tint text-ok",
        v.tono === "warn" && "border-warn text-warn",
        v.tono === "bad" && "border-bad text-bad"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          v.tono === "ok" && "bg-ok",
          v.tono === "warn" && "bg-warn",
          v.tono === "bad" && "bg-bad"
        )}
      />
      {v.texto}
    </span>
  );
}

export function IaResponde({
  conversation,
  onPatch,
}: {
  conversation: ConversationDto;
  onPatch: (patch: { aiEnabled?: boolean; reactivate?: boolean }) => Promise<void>;
}) {
  const activa = conversation.aiEnabled && !conversation.handoffAt;
  const [ocupado, setOcupado] = useState(false);
  return (
    <div className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-foreground">
      <span className="hidden sm:inline" aria-hidden>
        IA responde
      </span>
      <Switch
        checked={activa}
        disabled={ocupado}
        size="sm"
        label="IA responde en esta conversación"
        onCheckedChange={(on) => {
          setOcupado(true);
          void onPatch(on ? { aiEnabled: true, reactivate: true } : { aiEnabled: false }).finally(() =>
            setOcupado(false)
          );
        }}
      />
    </div>
  );
}

export type ModoComposer = "equipo" | "simular";

export function SelectorModo({ modo, onChange }: { modo: ModoComposer; onChange: (m: ModoComposer) => void }) {
  const opciones: { id: ModoComposer; label: string; Icon: typeof Users }[] = [
    { id: "simular", label: "Simular cliente", Icon: UserRound },
    { id: "equipo", label: "Responder como equipo", Icon: Users },
  ];
  return (
    <div role="radiogroup" aria-label="Modo del compositor" className="inline-flex rounded-full border bg-card p-0.5">
      {opciones.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={modo === id}
          onClick={() => onChange(id)}
          className={cn(
            "flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors",
            modo === id ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent"
          )}
        >
          <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Escribe COMO EL CLIENTE: el mensaje entra como entrante y, si hay cerebro
 * conectado, contesta. Solo en conversaciones de prueba (o con mocks): en una
 * real el servidor responde 409 `solo_pruebas`.
 */
export function SimularCliente({
  conversationId,
  onSimulado,
}: {
  conversationId: string;
  onSimulado: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enviar() {
    const t = texto.trim();
    if (!t) return;
    setEnviando(true);
    setError(null);
    const res = await fetch(`/api/conversations/${conversationId}/simulate-inbound`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: t }),
    }).catch(() => null);
    setEnviando(false);
    if (res?.ok) {
      setTexto("");
      onSimulado();
      return;
    }
    const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
    setError(data?.error?.message ?? "Sin conexión con el servidor");
  }

  return (
    <div className="border-b bg-bubble-ai px-3 py-2 lg:tarjeta lg:border-b-0">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar();
        }}
      >
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Escribe como si fueras el cliente…"
          aria-label="Mensaje del cliente simulado"
          className="h-9 min-w-0 flex-1 rounded-full border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-brand"
        />
        <button
          type="submit"
          disabled={enviando || !texto.trim()}
          className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" />
          {enviando ? "Enviando…" : "Enviar como cliente"}
        </button>
      </form>
      {error && <p className="mt-1.5 text-xs font-medium text-bad">{error}</p>}
    </div>
  );
}
