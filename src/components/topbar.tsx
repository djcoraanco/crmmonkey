"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import type { Branding } from "@/lib/branding";
import { fechaEnEspanol, tituloDeRuta } from "@/lib/nav";
import { BrandTile } from "@/components/brand-mark";

/**
 * Barra superior: título según la ruta («Bandeja», «Pipeline»,
 * «Servicios y Precios», «Ajustes»…) y la fecha de hoy en español. En el
 * teléfono, además, el botón que abre el cajón del menú.
 *
 * La fecha se pinta al montar (no en el servidor): así el servidor y el
 * navegador no discuten por la zona horaria y no hay desajuste de hidratación.
 */
export function Topbar({
  branding,
  navOpen,
  onOpenNav,
}: {
  branding: Branding;
  navOpen: boolean;
  onOpenNav: () => void;
}) {
  const pathname = usePathname();
  const titulo = tituloDeRuta(pathname, branding.name);
  const [fecha, setFecha] = useState("");
  useEffect(() => {
    setFecha(fechaEnEspanol());
    const t = setInterval(() => setFecha(fechaEnEspanol()), 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <header className="topbar flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 text-foreground lg:h-14 lg:rounded-[var(--radio-tarjeta)] lg:border lg:px-5 lg:shadow-tarjeta">
      <button
        onClick={onOpenNav}
        aria-label="Abrir el menú"
        aria-expanded={navOpen}
        className="rounded-md p-2 text-foreground hover:bg-accent lg:hidden"
      >
        <Menu className="h-5 w-5" strokeWidth={1.8} />
      </button>
      <BrandTile branding={branding} className="h-7 w-7 rounded-[9px] text-[13px] lg:hidden" />
      <h1 className="min-w-0 flex-1 truncate font-display text-[17px] font-extrabold tracking-tight text-fg lg:text-[20px]">
        {titulo}
      </h1>
      <p
        className="hidden shrink-0 text-[13px] font-medium text-muted sm:block"
        suppressHydrationWarning
      >
        {fecha}
      </p>
    </header>
  );
}
