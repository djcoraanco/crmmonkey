import { and, eq, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { readMediaFile } from "@/server/whatsapp/media";

/**
 * Transcripción automática de notas de voz (Whisper), OPCIONAL.
 *
 * Conector opcional en el sentido de la constitución (Principio II): apagado
 * por defecto, tras bandera (`WHISPER_PROVIDER` + `WHISPER_API_KEY`), aislado
 * en este adaptador y con degradación definida: si falta la llave, el
 * proveedor no responde o devuelve basura, la nota de voz se queda como
 * siempre (el adjunto en la bandeja) y nada se bloquea.
 *
 * Con transcripción, el mensaje entrante de audio gana el texto
 * `[Nota de voz transcrita]: "…"`. Es lo que viaja en la ráfaga del despacho,
 * así el agente «escucha» la nota sin descargar el audio.
 *
 * Proveedores (API compatible con OpenAI `/audio/transcriptions`):
 *  - `openai` → https://api.openai.com/v1 · modelo `whisper-1`
 *  - `groq`   → https://api.groq.com/openai/v1 · modelo `whisper-large-v3-turbo`
 * `WHISPER_BASE_URL` y `WHISPER_MODEL` permiten otro compatible.
 */

export const PREFIJO_TRANSCRIPCION = "[Nota de voz transcrita]:";

export type WhisperConfig = {
  provider: "openai" | "groq";
  apiKey: string;
  baseUrl: string;
  model: string;
  language: string;
};

const DEFAULTS = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "whisper-1" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", model: "whisper-large-v3-turbo" },
} as const;

/** Lee la configuración del entorno; null = apagado. Pura. */
export function whisperConfig(env: Record<string, string | undefined> = process.env): WhisperConfig | null {
  const provider = env.WHISPER_PROVIDER?.trim().toLowerCase();
  const apiKey = env.WHISPER_API_KEY?.trim();
  if (provider !== "openai" && provider !== "groq") return null;
  if (!apiKey || apiKey.startsWith("REEMPLAZA")) return null;
  const d = DEFAULTS[provider];
  return {
    provider,
    apiKey,
    baseUrl: (env.WHISPER_BASE_URL?.trim() || d.baseUrl).replace(/\/+$/, ""),
    model: env.WHISPER_MODEL?.trim() || d.model,
    language: env.WHISPER_LANGUAGE?.trim() || "es",
  };
}

/** El texto que se guarda en el mensaje. Pura. */
export function textoTranscrito(transcripcion: string, captionPrevio?: string | null): string {
  const limpio = transcripcion.replace(/\s+/g, " ").trim().replace(/"/g, "”");
  const linea = `${PREFIJO_TRANSCRIPCION} "${limpio}"`;
  return captionPrevio?.trim() ? `${captionPrevio.trim()}\n${linea}` : linea;
}

/** Extrae el texto de la respuesta del proveedor con tolerancia. Pura. */
export function extraerTexto(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const t = (json as { text?: unknown }).text;
  if (typeof t !== "string") return null;
  const limpio = t.trim();
  return limpio.length > 0 ? limpio.slice(0, 4000) : null;
}

/** Llama al proveedor. Dos intentos; nunca lanza (null = no se pudo). */
export async function transcribirAudio(
  cfg: WhisperConfig,
  audio: Buffer,
  mimeType: string,
  fileName = "nota-de-voz.ogg",
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), fileName);
      form.append("model", cfg.model);
      form.append("language", cfg.language);
      form.append("response_format", "json");
      const res = await fetchImpl(`${cfg.baseUrl}/audio/transcriptions`, {
        method: "POST",
        headers: { authorization: `Bearer ${cfg.apiKey}` },
        body: form,
        signal: AbortSignal.timeout(45_000),
      });
      if (res.status === 401 || res.status === 403) return null; // llave mala: no insistir
      if (!res.ok) continue;
      const texto = extraerTexto(await res.json().catch(() => null));
      if (texto) return texto;
    } catch {
      // hipo de red: un reintento y luego se rinde en silencio
    }
  }
  return null;
}

/**
 * Transcribe la nota de voz de un mensaje entrante ya descargado y le pone el
 * texto. Best-effort: jamás lanza. Solo escribe si el mensaje sigue sin texto
 * propio de transcripción (idempotente ante reintentos).
 */
export async function transcribirMensajeDeVoz(input: {
  organizationId: string;
  messageId: string;
  asset: Pick<typeof schema.mediaAsset.$inferSelect, "id" | "kind" | "mimeType" | "fileName" | "caption">;
}): Promise<boolean> {
  const cfg = whisperConfig();
  if (!cfg || input.asset.kind !== "audio") return false;
  try {
    const audio = await readMediaFile(input.organizationId, input.asset.id);
    const texto = await transcribirAudio(
      cfg,
      audio,
      input.asset.mimeType ?? "audio/ogg",
      input.asset.fileName ?? "nota-de-voz.ogg"
    );
    if (!texto) return false;
    await getDb()
      .update(schema.message)
      .set({ text: textoTranscrito(texto, input.asset.caption) })
      .where(
        and(
          eq(schema.message.organizationId, input.organizationId),
          eq(schema.message.id, input.messageId),
          or(isNull(schema.message.text), eq(schema.message.text, ""))
        )
      );
    return true;
  } catch (err) {
    console.warn(`[whisper] no se pudo transcribir ${input.messageId}: ${err}`);
    return false;
  }
}
