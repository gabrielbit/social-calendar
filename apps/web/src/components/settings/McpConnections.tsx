"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Copy, Unplug } from "lucide-react";
import { clientApiDelete, clientApiGet } from "@/lib/api-client";

type Connection = {
  id: string;
  clientName: string;
  scopes: string[];
  updatedAt: string;
};

type McpConnectionsProps = {
  showUrl?: boolean;
  showGuideLink?: boolean;
  className?: string;
};

export function McpConnections({
  showUrl = true,
  showGuideLink = true,
  className = "mt-8",
}: McpConnectionsProps) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [mcpUrl, setMcpUrl] = useState("/mcp");

  useEffect(() => {
    setMcpUrl(`${window.location.origin}/mcp`);
    clientApiGet<{ connections: Connection[] }>("/oauth/connections")
      .then((result) => setConnections(result.connections))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "No se pudieron cargar las conexiones"));
  }, []);

  async function copyUrl() {
    await navigator.clipboard.writeText(mcpUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function revoke(id: string) {
    setError("");
    try {
      await clientApiDelete(`/oauth/connections/${id}`);
      setConnections((current) => current.filter((item) => item.id !== id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo desconectar el agente");
    }
  }

  return (
    <section className={`${className} rounded-2xl border border-border bg-surface p-4`.trim()}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-accent" aria-hidden />
          <h2 className="text-sm font-medium text-ink">Agentes conectados</h2>
        </div>
        {showGuideLink ? (
          <Link href="/agentes" className="text-xs text-accent hover:underline">
            Cómo conectar
          </Link>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-ink-muted">
        {connections.length
          ? "Estos clientes pueden usar tu agenda. Podés desconectarlos cuando quieras."
          : "Todavía no hay ningún cliente conectado."}
      </p>
      {showUrl ? (
        <div className="mt-3 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-ink">
            {mcpUrl}
          </code>
          <button type="button" onClick={() => void copyUrl()} className="btn-secondary shrink-0">
            <Copy className="h-4 w-4" aria-hidden />
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      ) : null}

      {connections.length ? (
        <ul className="mt-4 space-y-2">
          {connections.map((connection) => (
            <li
              key={connection.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2"
            >
              <div>
                <p className="text-sm text-ink">{connection.clientName}</p>
                <p className="text-xs text-ink-muted">{connection.scopes.join(" · ")}</p>
              </div>
              <button type="button" onClick={() => void revoke(connection.id)} className="btn-secondary">
                <Unplug className="h-4 w-4" aria-hidden />
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
