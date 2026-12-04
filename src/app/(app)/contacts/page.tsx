import { ContactsClient } from "@/components/contacts/contacts-client";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  // la marca nombra las descargas de Excel/PDF; la moneda formatea
  // los campos de tipo Moneda.
  const branding = await getBranding().catch(() => null);
  return <ContactsClient marca={branding?.name ?? "CRM"} currency={branding?.currency ?? "MXN"} />;
}
