import { withAuth } from "@/lib/api";
import * as http from "@/server/http/services";

export const dynamic = "force-dynamic";

/** Reordenar el catálogo: `{ ids: [...] }` en el orden nuevo. */
export const POST = withAuth(http.REORDER);
