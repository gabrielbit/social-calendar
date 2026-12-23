"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";
import { shareablePath } from "@/lib/view-url";
import { track, type AnalyticsOrigin } from "@/lib/analytics";

export function ShareViewButton({ origen }: { origen: AnalyticsOrigin }) {
  const [message, setMessage] = useState("");

  async function shareView() {
    const path = shareablePath(window.location.pathname, new URLSearchParams(window.location.search));
    const url = `${window.location.origin}${path}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Agenda", url });
        track(origen, "compartir", "vista", { valor: "nativo" });
        return;
      }
      await navigator.clipboard.writeText(url);
      track(origen, "compartir", "vista", { valor: "copiado" });
      setMessage("Enlace copiado");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        track(origen, "compartir", "vista", { valor: "copiado" });
        setMessage("Enlace copiado");
      } catch {
        setMessage("No se pudo compartir");
      }
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        className="plan-button"
        aria-label="Compartir esta vista"
        title={message || "Compartir esta vista"}
        onClick={() => void shareView()}
      >
        <Share2 size={18} />
      </button>
      {message ? <span className="text-xs text-ink-muted" role="status">{message}</span> : null}
    </span>
  );
}
