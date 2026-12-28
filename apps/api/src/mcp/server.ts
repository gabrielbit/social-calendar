import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { McpIdentity } from "../oauth/service.js";
import { executeMcpTool, MCP_TOOLS, requiredScopeForTool } from "./tools.js";

function textResult(value: unknown, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return {
    content: [{ type: "text" as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

function assertComplexity(value: unknown, limit = 500) {
  let count = 0;
  const visit = (item: unknown) => {
    count += 1;
    if (count > limit) throw new Error("El input de la tool es demasiado complejo");
    if (Array.isArray(item)) item.forEach(visit);
    else if (item && typeof item === "object") Object.values(item).forEach(visit);
  };
  visit(value);
}

export function buildMcpServer(identity: McpIdentity) {
  const server = new Server(
    { name: "agenda-comunidad-mcp", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: MCP_TOOLS.filter((tool) => identity.scopes.includes(tool.scope)).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      ...(tool.meta ? { _meta: tool.meta } : {}),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    try {
      const args = (request.params.arguments || {}) as Record<string, unknown>;
      assertComplexity(args);
      const tool = MCP_TOOLS.find((item) => item.name === name);
      if (!tool) return textResult(`Tool desconocida: ${name}`, true);
      const scope = requiredScopeForTool(name);
      if (!identity.scopes.includes(scope)) {
        return textResult(`Falta el permiso OAuth ${scope}.`, true);
      }
      return textResult(await executeMcpTool(name, args, identity.userId));
    } catch (error) {
      return textResult(error instanceof Error ? error.message : "Error interno de la tool", true);
    }
  });

  return server;
}

export async function handleMcpHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  body: unknown,
  identity: McpIdentity,
) {
  const server = buildMcpServer(identity);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error("[mcp/transport]", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        }),
      );
    }
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
