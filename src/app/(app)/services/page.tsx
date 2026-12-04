import { ServicesClient } from "@/components/services/services-client";

export const dynamic = "force-dynamic";

/** «Servicios y Precios»: el catálogo que lee el agente. */
export default function ServicesPage() {
  return <ServicesClient />;
}
