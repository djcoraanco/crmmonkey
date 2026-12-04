"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Tags,
  Trash2,
} from "lucide-react";
import {
  agruparPorCategoria,
  formatServicePrice,
  ordenarServicios,
  PRICING_LABELS,
  PRICING_TYPES,
  SUGGESTED_CATEGORIES,
  UNIT_SUGGESTIONS,
  type PricingType,
  type ServiceDto,
} from "@/lib/services";
import { CURRENCIES, parseMoneyToCents } from "@/lib/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * «Servicios y Precios». El catálogo que el agente lee para informar
 * y cotizar: crear, editar, activar/desactivar, reordenar y eliminar
 * servicios y categorías, y cargar el catálogo de ejemplo.
 */

type Borrador = {
  id: string | null;
  category: string;
  name: string;
  description: string;
  specifications: string;
  pricingType: PricingType;
  price: string;
  currency: string;
  unitLabel: string;
  deliveryTime: string;
  isActive: boolean;
};

const VACIO: Borrador = {
  id: null,
  category: "",
  name: "",
  description: "",
  specifications: "",
  pricingType: "quote_required",
  price: "",
  currency: "MXN",
  unitLabel: "",
  deliveryTime: "",
  isActive: true,
};

function aBorrador(s: ServiceDto): Borrador {
  return {
    id: s.id,
    category: s.category,
    name: s.name,
    description: s.description ?? "",
    specifications: s.specifications ?? "",
    pricingType: s.pricingType,
    price: s.priceCents != null ? (s.priceCents / 100).toFixed(2) : "",
    currency: s.currency,
    unitLabel: s.unitLabel ?? "",
    deliveryTime: s.deliveryTime ?? "",
    isActive: s.isActive,
  };
}

async function leerError(res: Response | null): Promise<string> {
  if (!res) return "Sin conexión con el servidor";
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `Error ${res.status}`;
}

export function ServicesClient() {
  const [services, setServices] = useState<ServiceDto[]>([]);
  const [puedeEditar, setPuedeEditar] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  const [verInactivos, setVerInactivos] = useState(true);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/services").catch(() => null);
    if (res?.ok) {
      const data = (await res.json()) as { services: ServiceDto[]; puedeEditar: boolean };
      setServices(ordenarServicios(data.services));
      setPuedeEditar(data.puedeEditar);
    } else {
      setError(await leerError(res));
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const visibles = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    return services.filter(
      (s) =>
        (verInactivos || s.isActive) &&
        (!q ||
          s.name.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          (s.description ?? "").toLowerCase().includes(q))
    );
  }, [services, filtro, verInactivos]);

  const grupos = agruparPorCategoria(visibles);
  const categorias = useMemo(
    () => [...new Set([...services.map((s) => s.category), ...SUGGESTED_CATEGORIES])],
    [services]
  );
  const activos = services.filter((s) => s.isActive).length;
  const aCotizar = services.filter((s) => s.isActive && formatServicePrice(s).startsWith("Requiere")).length;

  async function cargarBase() {
    setError(null);
    const res = await fetch("/api/services/seed", { method: "POST" }).catch(() => null);
    if (!res?.ok) return setError(await leerError(res));
    const data = (await res.json()) as { creados: number; services: ServiceDto[] };
    setServices(ordenarServicios(data.services));
    setAviso(
      data.creados > 0
        ? `Se cargaron ${data.creados} servicio(s) del catálogo base. Edítalos a tu gusto.`
        : "El catálogo base ya estaba cargado: no se duplicó nada."
    );
  }

  async function patch(id: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/services/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) return setError(await leerError(res));
    await refetch();
  }

  async function borrar(s: ServiceDto) {
    if (!window.confirm(`¿Eliminar «${s.name}»? El agente dejará de ofrecerlo.`)) return;
    const res = await fetch(`/api/services/${s.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok && res?.status !== 204) return setError(await leerError(res));
    await refetch();
  }

  async function mover(s: ServiceDto, delta: -1 | 1) {
    const orden = ordenarServicios(services);
    const i = orden.findIndex((x) => x.id === s.id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= orden.length) return;
    [orden[i], orden[j]] = [orden[j]!, orden[i]!];
    setServices(orden.map((x, k) => ({ ...x, position: k })));
    const res = await fetch("/api/services/reorder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: orden.map((x) => x.id) }),
    }).catch(() => null);
    if (!res?.ok) setError(await leerError(res));
    await refetch();
  }

  async function renombrarCategoria(actual: string) {
    const nueva = window.prompt(`Nuevo nombre para la categoría «${actual}»`, actual)?.trim();
    if (!nueva || nueva === actual) return;
    for (const s of services.filter((x) => x.category === actual)) {
      await fetch(`/api/services/${s.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ category: nueva }),
      }).catch(() => null);
    }
    await refetch();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            {activos} servicio(s) activo(s) · {aCotizar} se cotizan a medida. El agente informa
            exactamente estos precios y nunca inventa uno.
          </p>
        </div>
        {puedeEditar && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void cargarBase()}>
              <PackagePlus className="h-4 w-4" strokeWidth={1.8} />
              Cargar catálogo de ejemplo
            </Button>
            <Button size="sm" onClick={() => setEditando({ ...VACIO })}>
              <Plus className="h-4 w-4" strokeWidth={1.8} />
              Nuevo servicio
            </Button>
          </div>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5 sm:px-6">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" aria-hidden />
          <Input
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            placeholder="Buscar servicio o categoría…"
            aria-label="Buscar servicio"
            className="pl-8"
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-foreground">
          <input
            type="checkbox"
            checked={verInactivos}
            onChange={(e) => setVerInactivos(e.target.checked)}
            className="accent-primary"
          />
          Mostrar inactivos
        </label>
      </div>

      {(aviso || error) && (
        <div
          role="status"
          className={cn(
            "mx-4 mt-3 rounded-sm border px-3 py-2 text-sm sm:mx-6",
            error ? "border-danger-soft bg-danger-tint text-danger-text" : "border-success-soft bg-success-tint text-success-text"
          )}
        >
          {error ?? aviso}
          <button className="ml-3 font-semibold underline" onClick={() => (setError(null), setAviso(null))}>
            Cerrar
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {cargando ? (
          <p className="text-sm text-muted">Cargando catálogo…</p>
        ) : services.length === 0 ? (
          <EmptyState
            icon={Tags}
            className="h-full"
            title="Aún no hay servicios"
            description="Crea tus servicios desde cero o carga un catálogo de ejemplo (rótulos, impresión y marketing) para editarlo a tu medida."
          />
        ) : (
          <div className="space-y-6">
            {grupos.map(({ category, items }) => (
              <section key={category} aria-labelledby={`cat-${category}`}>
                <div className="mb-2 flex items-center gap-2">
                  <h2 id={`cat-${category}`} className="font-display text-[17px] font-extrabold text-fg">
                    {category}
                  </h2>
                  <span className="text-xs font-medium text-muted">{items.length}</span>
                  {puedeEditar && (
                    <button
                      type="button"
                      onClick={() => void renombrarCategoria(category)}
                      className="rounded p-1 text-muted hover:bg-accent hover:text-foreground"
                      aria-label={`Renombrar la categoría ${category}`}
                      title="Renombrar categoría"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {items.map((s) => (
                    <li
                      key={s.id}
                      className={cn(
                        "rounded-lg border bg-panel p-4 shadow-sm",
                        !s.isActive && "border-dashed"
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[15px] font-semibold text-fg">{s.name}</h3>
                            {!s.isActive && <Badge variant="secondary">Inactivo</Badge>}
                            <Badge variant={s.pricingType === "quote_required" || s.priceCents == null ? "warning" : "success"}>
                              {s.pricingType === "quote_required" || s.priceCents == null
                                ? "A cotizar"
                                : PRICING_LABELS[s.pricingType]}
                            </Badge>
                          </div>
                          <p className="mt-1 text-[14px] font-semibold text-foreground">{formatServicePrice(s)}</p>
                          {s.description && <p className="mt-1 text-sm text-muted">{s.description}</p>}
                          {s.specifications && (
                            <p className="mt-1.5 text-[13px] text-foreground">
                              <span className="font-semibold">Para cotizar: </span>
                              {s.specifications}
                            </p>
                          )}
                          {s.deliveryTime && (
                            <p className="mt-1 text-[13px] text-muted">Entrega: {s.deliveryTime}</p>
                          )}
                        </div>
                        {puedeEditar && (
                          <Switch
                            size="sm"
                            checked={s.isActive}
                            label={s.isActive ? `Desactivar ${s.name}` : `Activar ${s.name}`}
                            onCheckedChange={(v) => void patch(s.id, { isActive: v })}
                          />
                        )}
                      </div>
                      {puedeEditar && (
                        <div className="mt-3 flex flex-wrap items-center gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEditando(aBorrador(s))}>
                            <Pencil className="h-3.5 w-3.5" /> Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditando({ ...aBorrador(s), id: null, name: `${s.name} (copia)` })}
                          >
                            <Copy className="h-3.5 w-3.5" /> Duplicar
                          </Button>
                          <Button size="icon" variant="ghost" aria-label="Subir" onClick={() => void mover(s, -1)}>
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label="Bajar" onClick={() => void mover(s, 1)}>
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto text-danger-text"
                            onClick={() => void borrar(s)}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Eliminar
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {editando && (
        <ServiceDialog
          inicial={editando}
          categorias={categorias}
          onClose={() => setEditando(null)}
          onSaved={async () => {
            setEditando(null);
            await refetch();
          }}
        />
      )}
    </div>
  );
}

function ServiceDialog({
  inicial,
  categorias,
  onClose,
  onSaved,
}: {
  inicial: Borrador;
  categorias: string[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [b, setB] = useState<Borrador>(inicial);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const set = (p: Partial<Borrador>) => setB((x) => ({ ...x, ...p }));
  const conPrecio = b.pricingType !== "quote_required";

  async function guardar() {
    setError(null);
    const priceCents = conPrecio ? parseMoneyToCents(b.price) : null;
    if (conPrecio && priceCents === null) {
      setError("Escribe el monto (o elige «Requiere cotización»).");
      return;
    }
    const body = {
      category: b.category.trim(),
      name: b.name.trim(),
      description: b.description,
      specifications: b.specifications,
      pricingType: b.pricingType,
      priceCents,
      currency: b.currency,
      unitLabel: b.unitLabel,
      deliveryTime: b.deliveryTime,
      isActive: b.isActive,
    };
    setGuardando(true);
    const res = await fetch(b.id ? `/api/services/${b.id}` : "/api/services", {
      method: b.id ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) return setError(await leerError(res));
    await onSaved();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={b.id ? "Editar servicio" : "Nuevo servicio"}
    >
      <div
        className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-lg border bg-popover p-5 shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-display text-[18px] font-extrabold text-fg">
          {b.id ? "Editar servicio" : "Nuevo servicio"}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-1">
            <Label htmlFor="srv-cat">Categoría</Label>
            <Input
              id="srv-cat"
              list="srv-categorias"
              value={b.category}
              onChange={(e) => set({ category: e.target.value })}
              placeholder="Letreros Neón LED"
            />
            <datalist id="srv-categorias">
              {categorias.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1.5 sm:col-span-1">
            <Label htmlFor="srv-name">Nombre del servicio</Label>
            <Input id="srv-name" value={b.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="srv-desc">Descripción comercial</Label>
            <Textarea
              id="srv-desc"
              rows={3}
              value={b.description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="Qué es, para qué sirve y por qué conviene."
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="srv-spec">Materiales / opciones y datos que pedirle al cliente</Label>
            <Textarea
              id="srv-spec"
              rows={3}
              value={b.specifications}
              onChange={(e) => set({ specifications: e.target.value })}
              placeholder="Ej. acrílico 3-10 mm. Pedir: medidas ancho x alto, foto del espacio, logo en vector, ubicación para instalación."
            />
          </div>

          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium text-foreground">Precio</legend>
            <div className="flex flex-wrap gap-2">
              {PRICING_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set({ pricingType: t })}
                  aria-pressed={b.pricingType === t}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-sm font-medium",
                    b.pricingType === t
                      ? "border-brand bg-brand-tint text-brand-text"
                      : "border-border-strong text-foreground hover:bg-accent"
                  )}
                >
                  {t === "quote_required" ? "Sin precio / Requiere cotización" : PRICING_LABELS[t]}
                </button>
              ))}
            </div>
            {conPrecio ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="srv-price">{b.pricingType === "from" ? "Desde" : "Monto"}</Label>
                  <Input
                    id="srv-price"
                    inputMode="decimal"
                    value={b.price}
                    onChange={(e) => set({ price: e.target.value })}
                    placeholder="1500.00"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="srv-cur">Moneda</Label>
                  <select
                    id="srv-cur"
                    value={b.currency}
                    onChange={(e) => set({ currency: e.target.value })}
                    className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="srv-unit">Unidad</Label>
                  <Input
                    id="srv-unit"
                    list="srv-unidades"
                    value={b.unitLabel}
                    onChange={(e) => set({ unitLabel: e.target.value })}
                    placeholder="por m²"
                  />
                </div>
              </div>
            ) : (
              <p className="rounded-sm border border-warning-soft bg-warning-tint px-3 py-2 text-[13px] text-warning-text">
                El agente nunca dará un precio de este servicio: explicará que se cotiza a medida y
                ofrecerá hablar con un asesor o agendar una llamada telefónica.
              </p>
            )}
            <datalist id="srv-unidades">
              {UNIT_SUGGESTIONS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="srv-time">Tiempo estimado de entrega</Label>
            <Input
              id="srv-time"
              value={b.deliveryTime}
              onChange={(e) => set({ deliveryTime: e.target.value })}
              placeholder="3-5 días hábiles"
            />
          </div>
          <div className="flex items-end gap-2 pb-1">
            <Switch checked={b.isActive} onCheckedChange={(v) => set({ isActive: v })} label="Servicio activo" />
            <span className="text-sm font-medium text-foreground">{b.isActive ? "Activo" : "Inactivo"}</span>
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={guardando || !b.name.trim() || !b.category.trim()} onClick={() => void guardar()}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
