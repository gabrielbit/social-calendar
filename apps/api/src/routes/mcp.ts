import type { FastifyPluginAsync } from "fastify";
import { requireMcpAuth } from "../mcp/auth.js";
import { handleMcpHttpRequest } from "../mcp/server.js";
import { oauthAuthorizationServerMetadata, oauthProtectedResourceMetadata } from "./oauth.js";

const mcpRoutes: FastifyPluginAsync = async (app) => {
  app.get("/.well-known/oauth-authorization-server", async (request) =>
    oauthAuthorizationServerMetadata(request),
  );
  app.get("/.well-known/oauth-protected-resource", async (request) =>
    oauthProtectedResourceMetadata(request),
  );
  app.get("/.well-known/oauth-protected-resource/mcp", async (request) =>
    oauthProtectedResourceMetadata(request),
  );

  app.post("/mcp", async (request, reply) => {
    const identity = await requireMcpAuth(request, reply);
    if (!identity) return;
    reply.hijack();
    await handleMcpHttpRequest(request.raw, reply.raw, request.body, identity);
  });

  app.get("/mcp", async (_request, reply) => {
    return reply.code(405).send({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Este servidor MCP usa POST stateless." },
      id: null,
    });
  });

  app.delete("/mcp", async (_request, reply) => {
    return reply.code(405).send({
      jsonrpc: "2.0",
      error: { code: -32000, message: "No hay una sesión persistente para cerrar." },
      id: null,
    });
  });
};

export default mcpRoutes;
