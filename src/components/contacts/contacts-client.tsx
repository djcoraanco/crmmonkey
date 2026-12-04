"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  BotOff,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  MessageSquareText,
  Search,
  Send,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import type { ContactDto } from "@/lib/types";
import { cn, formatPhone } from "@/lib/utils";
import { formatMoneyCents } from "@/lib/money";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SOURCE_LABELS } from "@/server/contact-source";
import { priorityRank } from "@/server/leads/priority";
import { PriorityBadge } from "@/components/pipeline/priority-picker";
import { ImportContactsDialog } from "./import-contacts-dialog";
import { NewContactDialog } from "./new-contact-dialog";
import { StartConversation } from "./start-conversation";
import { CustomFieldInputs, useCustomFields } from "./custom-field-inputs";
import { CustomFieldsManager } from "./custom-fields-manager";
import { CHANNEL_LABELS, CHANNEL_SHORT, CHANNEL_VALUES, etiquetasDeTexto, type ChannelValue } from "@/lib/contact-extras";
import { formatearValor, type CustomFieldDto, type CustomValues } from "@/lib/custom-fields";
import {
  descargar,
  documentoPdf,
  libroExcel,
  MIME_PDF,
  MIME_XLSX,
  nombreArchivo,
  tablaDeContactos,
} from "@/lib/contacts-export";

export function ContactsClient({
  marca = "CRM",
  currency = "MXN",
  timeZone,
}: {
  /** nombre de la marca para el título y el nombre de las descargas. */
  marca?: string;
  currency?: string;
  timeZone?: string;
} = {}) {
  const router = useRouter();
  const [channel, setChannel] = useState("all");
  const [tag, setTag] = useState("all");
  const [gestionandoCampos, setGestionandoCampos] = useState(false);
  const [exportando, setExportando] = useState<"xlsx" | "pdf" | null>(null);
  const campos = useCustomFields();
  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("all");
  const [stages, setStages] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<ContactDto | null>(null);
  const [creando, setCreando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [escribiendo, setEscribiendo] = useState<ContactDto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Mismo rescate que en la Bandeja: lo tecleado antes de que hidrate el JS
  // se perdía en silencio. Ver conversation-list.tsx.
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/pipeline/stages").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json()) as { stages: { name: string }[] };
      setStages(data.stages.map((s) => s.name));
    })();
  }, []);

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (stage !== "all") params.set("stage", stage);
    if (channel !== "all") params.set("channel", channel);
    if (showArchived) params.set("archived", "true");
    const res = await fetch(`/api/contacts?${params}`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { contacts: ContactDto[] };
    // A quién llamar primero: alta arriba, sin prioridad al final. El orden lo
    // decide esta lista, no el servidor, porque es una preferencia de trabajo y
    // no un dato del contacto.
    setContacts(
      [...data.contacts].sort(
        (a, b) => priorityRank(a.priority ?? null) - priorityRank(b.priority ?? null)
      )
    );
  }, [query, stage, channel, showArchived]);

  useEffect(() => {
    const t = setTimeout(() => void refetch(), 250);
    return () => clearTimeout(t);
  }, [refetch]);

  async function patch(id: string, body: Record<string, unknown>): Promise<string | null> {
    const res = await fetch(`/api/contacts/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    void refetch();
    if (!res) return "Sin conexión. Intenta de nuevo.";
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return data?.error?.message ?? "No se pudo guardar";
    }
    return null;
  }

  // Prototipo: filtro por etiqueta, sobre lo que ya filtró el servidor.
  const etiquetas = [...new Set(contacts.flatMap((c) => c.tags ?? []))].sort((a, b) => a.localeCompare(b, "es"));
  const visibles = tag === "all" ? contacts : contacts.filter((c) => c.tags?.includes(tag));

  // exporta EXACTAMENTE la lista en pantalla (ya filtrada).
  async function exportar(formato: "xlsx" | "pdf") {
    setExportando(formato);
    try {
      const tabla = tablaDeContactos(visibles, campos.fields, { currency, timeZone });
      const bytes = formato === "xlsx" ? await libroExcel(tabla, marca) : await documentoPdf(tabla, marca);
      descargar(bytes, nombreArchivo(marca, formato), formato === "xlsx" ? MIME_XLSX : MIME_PDF);
    } finally {
      setExportando(null);
    }
  }

  const filtrando = Boolean(query.trim()) || stage !== "all" || channel !== "all";

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-tight">Contactos</h2>
          <Button size="sm" onClick={() => setCreando(true)}>
            <UserPlus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            Nuevo contacto
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setImportando(true)}>
            <Upload className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            Importar
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setGestionandoCampos(true)}>
            <SlidersHorizontal className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            Campos personalizados
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={visibles.length === 0 || exportando !== null}
            title="Descarga solo la lista filtrada en pantalla"
            onClick={() => void exportar("xlsx")}
          >
            <FileSpreadsheet className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            {exportando === "xlsx" ? "Generando…" : "Descargar Excel"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={visibles.length === 0 || exportando !== null}
            title="Descarga solo la lista filtrada en pantalla"
            onClick={() => void exportar("pdf")}
          >
            <FileText className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
            {exportando === "pdf" ? "Generando…" : "Descargar PDF"}
          </Button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-primary"
            />
            Ver archivados
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            aria-label="Filtrar por canal"
            className="h-9 rounded-md border border-input bg-card px-2 text-sm"
          >
            <option value="all">Todo canal</option>
            {CHANNEL_VALUES.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABELS[c]}
              </option>
            ))}
          </select>
          {etiquetas.length > 0 && (
            <select
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              aria-label="Filtrar por etiqueta"
              className="h-9 rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="all">Todas las etiquetas</option>
              {etiquetas.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
          {stages.length > 0 && (
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="Filtrar por etapa del embudo"
              className="h-9 rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="all">Toda etapa</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              ref={inputRef}
              placeholder="Buscar por nombre o teléfono…"
              aria-label="Buscar contacto"
              defaultValue=""
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-8 sm:w-72"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {contacts.length === 0 ? (
          filtrando ? (
            <EmptyState
              icon={Search}
              className="h-full"
              title="Sin resultados"
              description={
                <>
                  Nadie coincide con
                  {query.trim() ? ` «${query.trim()}»` : ""}
                  {query.trim() && stage !== "all" ? " en" : ""}
                  {stage !== "all" ? ` la etapa «${stage}»` : ""}
                  {channel !== "all" ? ` en ${CHANNEL_LABELS[channel as ChannelValue] ?? channel}` : ""}.
                </>
              }
            />
          ) : (
            <EmptyState
              icon={Users}
              className="h-full"
              title="Sin contactos"
              description="Cada persona que escriba a tu WhatsApp quedará registrada aquí automáticamente."
            />
          )
        ) : (
          // Prototipo: tabla en una tarjeta: Nombre, Canal, Etapa,
          // Etiquetas, Origen, Valor, Último mensaje y las acciones.
          <div className="rounded-[14px] border border-line bg-panel">
            <p className="border-b border-line px-4 py-2.5 text-[12.5px] text-muted">
              {visibles.length} de {contacts.length} contactos · la descarga incluye solo los que ves con estos filtros
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-[13.5px]">
                <thead>
                  <tr className="border-b border-line text-left">
                    {["Nombre", "Canal", "Etapa", "Etiquetas", "Origen", "Valor", "Último mensaje", ""].map((h, i) => (
                      <th
                        key={h || i}
                        scope="col"
                        className="whitespace-nowrap px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted"
                      >
                        {h || <span className="sr-only">Acciones</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((c) => {
                    const canal = (c.channel ?? "whatsapp") as ChannelValue;
                    return (
                      <tr key={c.id} className="border-b border-line last:border-b-0 hover:bg-panel2">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <ContactAvatar name={c.name} seed={c.id} size="sm" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-bold text-foreground">{c.name}</span>
                                {c.priority && <PriorityBadge value={c.priority} />}
                                {c.archivedAt && <Badge variant="secondary">Archivado</Badge>}
                                {c.aiPaused && (
                                  <Badge variant="warning" title="El agente no le responde a este contacto: lo atiendes tú">
                                    <BotOff className="mr-1 h-3 w-3" strokeWidth={1.8} />
                                    Humano
                                  </Badge>
                                )}
                              </div>
                              <span className="block truncate text-[12px] text-muted">{formatPhone(c.phone)}</span>
                              <ResumenCampos fields={campos.fields} values={c.customFields} currency={currency} />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            title={CHANNEL_LABELS[canal]}
                            className={cn(
                              "inline-grid h-[18px] min-w-[26px] place-items-center rounded-[5px] border-2 bg-card px-1 font-mono text-[10px] font-bold text-foreground",
                              canal === "instagram" ? "border-ig" : canal === "messenger" ? "border-fb" : canal === "tiktok" ? "border-fg" : "border-wa"
                            )}
                          >
                            {CHANNEL_SHORT[canal]}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">{c.stageName ?? "—"}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex max-w-[220px] flex-wrap gap-1">
                            {(c.tags ?? []).map((t) => (
                              <span key={t} className="whitespace-nowrap rounded-full border border-line bg-panel2 px-2 py-px text-[12px] text-foreground">
                                {t}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2.5 text-muted">
                          {c.source ? SOURCE_LABELS[c.source.value] : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                          {c.amountCents != null ? formatMoneyCents(c.amountCents, c.currency ?? currency) : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted">{hace(c.lastMessageAt)}</td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>
                              Editar
                            </Button>
                            {/* A quien nunca escribió hay que abrirle la conversación con
                                una plantilla: es regla de Meta, no del CRM. */}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Escribir primero"
                              title="Escribir primero (con plantilla)"
                              onClick={() => setEscribiendo(c)}
                            >
                              <Send className="h-4 w-4" />
                            </Button>
                            <Link href={`/inbox?contact=${c.id}`}>
                              <Button variant="ghost" size="icon" aria-label="Abrir conversación">
                                <MessageSquareText className="h-4 w-4" />
                              </Button>
                            </Link>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={c.archivedAt ? "Desarchivar" : "Archivar"}
                              onClick={() => void patch(c.id, { archived: !c.archivedAt })}
                            >
                              {c.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visibles.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-muted">
                        Ningún contacto coincide con esos filtros.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {editing && (
        <EditDialog
          contact={editing}
          fields={campos.fields}
          currency={currency}
          onClose={() => setEditing(null)}
          onSave={async (patchBody) => {
            const err = await patch(editing.id, patchBody);
            if (!err) setEditing(null);
            return err;
          }}
        />
      )}

      {escribiendo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Escribir primero"
        >
          <div className="w-full max-w-md rounded-lg border bg-popover p-4 shadow-pop">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">
                Escribir a {escribiendo.name}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => setEscribiendo(null)}>
                Cerrar
              </Button>
            </div>
            <StartConversation
              contactId={escribiendo.id}
              onStarted={() => {
                const contactId = escribiendo.id;
                setEscribiendo(null);
                // La Bandeja resuelve por CONTACTO (`?contact=`), no por
                // conversación: con `?conversation=` no seleccionaría nada.
                router.push(`/inbox?contact=${contactId}`);
              }}
            />
          </div>
        </div>
      )}

      {importando && (
        <ImportContactsDialog
          onClose={() => setImportando(false)}
          onImported={() => void refetch()}
        />
      )}

      {gestionandoCampos && (
        <CustomFieldsManager
          fields={campos.fields}
          puedeEditar={campos.puedeEditar}
          onClose={() => setGestionandoCampos(false)}
          onChanged={async () => {
            await campos.reload();
            void refetch();
          }}
        />
      )}

      {creando && (
        <NewContactDialog
          fields={campos.fields}
          currency={currency}
          onClose={() => setCreando(false)}
          onCreated={() => {
            setCreando(false);
            void refetch();
          }}
          onOpenExisting={(contactId) => {
            setCreando(false);
            router.push(`/inbox?contact=${contactId}`);
          }}
        />
      )}
    </div>
  );
}

/** hasta 3 campos personalizados con valor, en una línea. */
function ResumenCampos({
  fields,
  values,
  currency,
}: {
  fields: CustomFieldDto[];
  values?: Record<string, unknown>;
  currency: string;
}) {
  if (!values) return null;
  const partes = fields
    .map((f) => ({ f, texto: formatearValor(f, values[f.key], currency) }))
    .filter((x) => x.texto)
    .slice(0, 3);
  if (partes.length === 0) return null;
  return (
    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
      {partes.map(({ f, texto }) => `${f.label}: ${texto}`).join(" · ")}
    </p>
  );
}

function EditDialog({
  contact,
  fields,
  currency,
  onClose,
  onSave,
}: {
  contact: ContactDto;
  fields: CustomFieldDto[];
  currency: string;
  onClose: () => void;
  onSave: (patch: {
    name: string;
    notes: string;
    aiPaused?: boolean;
    tags: string[];
    customFields?: CustomValues;
  }) => Promise<string | null>;
}) {
  const [name, setName] = useState(contact.name);
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [aiPaused, setAiPaused] = useState(contact.aiPaused ?? false);
  const [tags, setTags] = useState((contact.tags ?? []).join(", "));
  const [custom, setCustom] = useState<CustomValues>(contact.customFields ?? {});
  const [error, setError] = useState<string | null>(null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-lg border bg-popover p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-semibold">Editar contacto</h3>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-name">
              Nombre
            </label>
            <Input
              id="edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-notes">
              Notas
            </label>
            <Textarea
              id="edit-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="edit-tags">
              Etiquetas
            </label>
            <Input
              id="edit-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="neón, urgente"
            />
          </div>
          <CustomFieldInputs
            fields={fields}
            values={custom}
            currency={currency}
            idPrefix="edit-cf"
            onChange={(k, v) => setCustom((prev) => ({ ...prev, [k]: v }))}
          />
          {/* 027 */}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={aiPaused}
              onChange={(e) => setAiPaused(e.target.checked)}
              className="mt-0.5 accent-primary"
            />
            <span>
              El agente no le responde
              <span className="block text-[11px] text-text-3">
                Sus mensajes llegan a la Bandeja y los atiendes tú.
              </span>
            </span>
          </label>
        </div>
        {error && <p className="mt-3 text-xs text-danger-text">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={!name.trim()}
            onClick={async () => {
              setError(null);
              const err = await onSave({
                name: name.trim(),
                notes,
                tags: etiquetasDeTexto(tags),
                ...(fields.length > 0 ? { customFields: custom } : {}),
                // Solo si cambió: mandarlo siempre reescribiría el interruptor
                // de la Bandeja cada vez que alguien corrige un nombre.
                ...(aiPaused !== (contact.aiPaused ?? false) ? { aiPaused } : {}),
              });
              if (err) setError(err);
            }}
          >
            Guardar
          </Button>
        </div>
      </div>
    </div>
  );
}

/** «hace 5 min», «hace 3 h», «hace 2 d» (como el prototipo). */
function hace(iso: string | null | undefined): string {
  if (!iso) return "—";
  const min = (Date.now() - new Date(iso).getTime()) / 60_000;
  if (!Number.isFinite(min)) return "—";
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${Math.round(min)} min`;
  if (min < 1440) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} d`;
}
