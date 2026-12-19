"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { clientApiGet, clientApiPost } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";

type AuthorizationDetails = {
  client: { name: string };
  scopes: Array<{ id: string; label: string }>;
};

export function McpAuthorize() {
  const params = useSearchParams();
  const request = params.get("request") || "";
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const next = `/mcp/authorize?request=${encodeURIComponent(request)}`;
    const supabase = createClient();
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) {
        window.location.href = `/auth/login?next=${encodeURIComponent(next)}`;
        return;
      }
      setReady(true);
    });
  }, [request]);

  useEffect(() => {
    if (!ready || !request) return;
    clientApiGet<AuthorizationDetails>(`/oauth/requests/${encodeURIComponent(request)}`)
      .then(setDetails)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "No se pudo cargar la autorización"));
  }, [ready, request]);

  async function finish(action: "approve" | "reject") {
    setSubmitting(true);
    setError("");
    try {
      const result = await clientApiPost<{ redirectUrl: string }>(
        `/oauth/requests/${encodeURIComponent(request)}/${action}`,
        {},
      );
      window.location.href = result.redirectUrl;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo completar la autorización");
      setSubmitting(false);
    }
  }

  if (!ready || (!details && !error)) {
    return <p className="text-center text-ink-muted">Cargando…</p>;
  }

  return (
    <section className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-surface p-6">
      <div className="mb-5 flex items-center gap-3">
        <span className="rounded-full bg-accent-soft p-2 text-accent">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-xl font-semibold text-ink">Conectar con Agenda Comunidad</h1>
          {details ? (
            <p className="text-sm text-ink-muted">{details.client.name} solicita acceso</p>
          ) : null}
        </div>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>
      ) : details ? (
        <>
          <h2 className="mb-2 text-sm font-medium text-ink">Permisos solicitados</h2>
          <ul className="mb-6 space-y-2 text-sm text-ink-muted">
            {details.scopes.map((scope) => (
              <li key={scope.id} className="rounded-md bg-white/[0.03] px-3 py-2">
                {scope.label}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={submitting} onClick={() => finish("reject")} className="btn-secondary">
              Cancelar
            </button>
            <button type="button" disabled={submitting} onClick={() => finish("approve")} className="btn-primary">
              {submitting ? "Conectando…" : "Autorizar"}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
