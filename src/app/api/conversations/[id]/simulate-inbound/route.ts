import { withAuth } from "@/lib/api";
import * as http from "@/server/http/simulate-inbound";

export const dynamic = "force-dynamic";

export const POST = withAuth(http.POST);
