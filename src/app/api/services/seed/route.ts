import { withAuth } from "@/lib/api";
import * as http from "@/server/http/services";

export const dynamic = "force-dynamic";

/** «Cargar catálogo de ejemplo» (idempotente). */
export const POST = withAuth(http.SEED);
