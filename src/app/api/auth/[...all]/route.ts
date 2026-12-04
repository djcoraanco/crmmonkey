import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

// El handler se resuelve en cada petición (no al importar): `getAuth()` valida
// el entorno, y el build de Docker no tiene secretos.
export const { GET, POST } = toNextJsHandler((req: Request) => getAuth().handler(req));
