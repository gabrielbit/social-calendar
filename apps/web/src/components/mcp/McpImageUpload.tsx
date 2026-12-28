"use client";

import { useEffect, useState } from "react";
import { ImagePlus } from "lucide-react";
import { apiUrl } from "@/lib/api-url";

const MAX_EVENT_IMAGE_BYTES = 8 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

type UploadStatus = "pending" | "uploaded" | "expired";

export function McpImageUpload({ token }: { token: string }) {
  const [status, setStatus] = useState<UploadStatus | "loading">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(apiUrl(`/mcp/event-images/${encodeURIComponent(token)}`), { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { status?: UploadStatus; error?: string } | null;
        if (!active) return;
        if (!response.ok) {
          setStatus("expired");
          setError(body?.error || "Ese enlace de subida no es válido");
          return;
        }
        setStatus(body?.status ?? "expired");
      })
      .catch(() => {
        if (!active) return;
        setStatus("expired");
        setError("No se pudo abrir el enlace de subida");
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  async function upload(file: File) {
    setError("");
    if (!ACCEPT.split(",").includes(file.type)) {
      setError("Usá una imagen JPEG, PNG, WEBP o GIF");
      return;
    }
    if (file.size > MAX_EVENT_IMAGE_BYTES) {
      setError("La imagen pesa más de 8 MB");
      return;
    }
    setBusy(true);
    setPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
    try {
      const response = await fetch(apiUrl(`/mcp/event-images/${encodeURIComponent(token)}`), {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(body?.error || "No se pudo subir la imagen");
      setStatus("uploaded");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo subir la imagen");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-border bg-surface p-5">
      <h1 className="text-lg font-medium text-ink">Subí la imagen del plan</h1>
      <p className="mt-2 text-sm text-ink-muted">
        El archivo viaja directo a Agenda. Cuando termine, volvé al chat y avisá que ya está.
      </p>

      {status === "loading" ? <p className="mt-6 text-sm text-ink-muted">Cargando…</p> : null}

      {status === "expired" ? (
        <p className="mt-6 text-sm text-ink">{error || "Este enlace venció. Pedile al agente uno nuevo."}</p>
      ) : null}

      {status === "uploaded" ? (
        <div className="mt-6 space-y-3">
          {preview ? <img src={preview} alt="" className="max-h-72 w-full rounded-xl object-contain" /> : null}
          <p className="text-sm text-ink">Listo. La imagen ya quedó guardada. Podés volver al chat.</p>
        </div>
      ) : null}

      {status === "pending" ? (
        <div className="mt-6 space-y-4">
          {preview ? <img src={preview} alt="" className="max-h-72 w-full rounded-xl object-contain" /> : null}
          <label className="btn-primary w-full cursor-pointer">
            <ImagePlus className="h-4 w-4" aria-hidden />
            {busy ? "Subiendo…" : "Elegir imagen"}
            <input
              type="file"
              accept={ACCEPT}
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = "";
              }}
            />
          </label>
          {error ? <p className="text-sm text-red-400">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
