"use client";

import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { McpConnections } from "@/components/settings/McpConnections";

const CREATE_EXAMPLE =
  "Creá un plan el sábado 26 de diciembre a las 21:00 en Palermo. Se llama Noche de jazz, es gratis y dura dos horas. Si te paso una imagen, usala de portada.";

export function AgentGuide() {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedExample, setCopiedExample] = useState(false);
  const [mcpUrl, setMcpUrl] = useState("/mcp");

  useEffect(() => {
    setMcpUrl(`${window.location.origin}/mcp`);
  }, []);

  async function copy(value: string, kind: "url" | "example") {
    await navigator.clipboard.writeText(value);
    if (kind === "url") {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
      return;
    }
    setCopiedExample(true);
    window.setTimeout(() => setCopiedExample(false), 2000);
  }

  return (
    <div className="space-y-8">
      <McpConnections showUrl={false} showGuideLink={false} className="" />

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h2 className="text-sm font-medium text-ink">URL para conectar</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Claude y ChatGPT se conectan a esta dirección. Te van a pedir iniciar sesión en Agenda y autorizar el acceso.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-ink">
            {mcpUrl}
          </code>
          <button type="button" onClick={() => void copy(mcpUrl, "url")} className="btn-secondary shrink-0">
            <Copy className="h-4 w-4" aria-hidden />
            {copiedUrl ? "Copiado" : "Copiar"}
          </button>
        </div>
        <p className="mt-3 text-xs text-ink-muted">
          Claude y ChatGPT se conectan desde internet. En producción usá la URL pública del sitio. Un localhost solo sirve para pruebas en tu máquina.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-medium text-ink">Claude</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-muted">
          <li>Abrí Claude y andá a Plugins.</li>
          <li>Tocá Agregar y después Agregar conector personalizado.</li>
          <li>Pegá la URL de arriba. Si pide un nombre, usá Agenda Social.</li>
          <li>Dejá Método de inicio de sesión en OAuth y Cliente OAuth en Registro automático (DCR). No hace falta client ID ni secreto.</li>
          <li>Tocá Agregar. Si el conector queda en Sin conectar, tocá Conectar.</li>
          <li>Cuando Claude te mande a Agenda, iniciá sesión y tocá Autorizar.</li>
        </ol>
      </section>

      <section>
        <h2 className="text-lg font-medium text-ink">ChatGPT</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink-muted">
          <li>En ChatGPT web, abrí Plugins.</li>
          <li>Tocá el botón + y elegí Agregar servidor MCP personalizado.</li>
          <li>Poné un nombre, por ejemplo Agenda Social, y pegá la URL de arriba.</li>
          <li>Elegí autenticación OAuth, aceptá el aviso y creá el plugin.</li>
          <li>Cuando ChatGPT te mande a Agenda, iniciá sesión y tocá Autorizar.</li>
          <li>En el chat, escribí @ y elegí Agenda Social para usarla.</li>
        </ol>
        <p className="mt-3 text-xs text-ink-muted">
          En ChatGPT, los conectores MCP personalizados dependen del plan y de los permisos del espacio de trabajo.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-ink">Ejemplo para crear un plan</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Después de conectar, pedile esto al agente. Puede leer tu agenda, editar el plan, buscar gente y seguir perfiles.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copy(CREATE_EXAMPLE, "example")}
            className="btn-secondary shrink-0"
          >
            <Copy className="h-4 w-4" aria-hidden />
            {copiedExample ? "Copiado" : "Copiar"}
          </button>
        </div>
        <blockquote className="mt-3 rounded-xl border border-border bg-canvas px-3 py-3 text-sm text-ink">
          {CREATE_EXAMPLE}
        </blockquote>
        <p className="mt-3 text-xs text-ink-muted">
          Si adjuntás una foto, el agente tiene que usar el archivo o un enlace de subida. Pegarla en base64 la deja rota o a medias.
        </p>
      </section>
    </div>
  );
}
