"use client";

import { useState } from "react";
import { DatabaseBackup, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Ajustes → Respaldos: descarga una copia de seguridad comprimida
 * (`.json.gz`) con todo lo de la organización.
 */
export function BackupsClient() {
  const [estado, setEstado] = useState<"listo" | "generando" | "hecho" | "error">("listo");
  const [detalle, setDetalle] = useState<string | null>(null);

  async function descargar() {
    setEstado("generando");
    setDetalle(null);
    const res = await fetch("/api/settings/backups", { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setDetalle(body?.error?.message ?? "No se pudo generar el respaldo");
      setEstado("error");
      return;
    }
    const nombre =
      /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "crm-respaldo.json.gz";
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDetalle(`${nombre} · ${(blob.size / 1024).toFixed(1)} KB · ${res.headers.get("x-backup-tables") ?? "?"} tablas`);
    setEstado("hecho");
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DatabaseBackup className="h-5 w-5" strokeWidth={1.8} aria-hidden />
            Copia de seguridad
          </CardTitle>
          <CardDescription>
            Descarga un archivo <code>.json.gz</code> con los contactos, conversaciones, mensajes,
            pipeline, servicios y precios, campos personalizados, citas y la configuración de tu
            organización. Las llaves y tokens viajan cifrados, tal como están guardados.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button onClick={() => void descargar()} disabled={estado === "generando"}>
            <Download className="h-4 w-4" strokeWidth={1.8} />
            {estado === "generando" ? "Generando respaldo…" : "Descargar respaldo (.json.gz)"}
          </Button>
          {detalle && (
            <p className={estado === "error" ? "text-sm text-destructive" : "text-sm text-foreground"} role="status">
              {estado === "hecho" ? "Listo: " : ""}
              {detalle}
            </p>
          )}
          <p className="text-[13px] text-muted">
            Los archivos subidos (adjuntos, logo) viven en el volumen <code>/data</code> del servidor
            y se respaldan aparte; la guía está en <code>DEPLOY.md</code>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
