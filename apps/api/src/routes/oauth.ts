import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import {
  approveAuthorizationRequest,
  createAuthorizationRequest,
  exchangeAuthorizationCode,
  exchangeRefreshToken,
  getAuthorizationRequest,
  listMcpConnections,
  registerPublicClient,
  rejectAuthorizationRequest,
  revokeMcpGrant,
  revokeMcpToken,
} from "../oauth/service.js";
import { MCP_SCOPE_LABELS, MCP_SCOPES, parseScopes, type McpScope } from "../oauth/scopes.js";
import { mcpPublicOrigin, mcpResourceUrl } from "../oauth/urls.js";
const oauthRate = new Map<string, { startedAt: number; count: number }>();

function rateLimit(ip: string) {
  const now = Date.now();
  const previous = oauthRate.get(ip);
  const bucket =
    !previous || now - previous.startedAt >= 60_000 ? { startedAt: now, count: 0 } : previous;
  bucket.count += 1;
  oauthRate.set(ip, bucket);
  if (oauthRate.size > 10_000) {
    for (const [candidate, value] of oauthRate) {
      if (now - value.startedAt >= 60_000) oauthRate.delete(candidate);
    }
  }
  return bucket.count <= 60;
}

const registerSchema = z.object({
  client_name: z.string().trim().min(1).max(160).default("Cliente MCP"),
  redirect_uris: z.array(z.string().min(1)).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.literal("none").optional(),
});

function bodyRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

export const oauthAuthorizationServerMetadata = (request?: FastifyRequest) => {
  const origin = mcpPublicOrigin(request);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: MCP_SCOPES,
  };
};

export const oauthProtectedResourceMetadata = (request?: FastifyRequest) => ({
  resource: mcpResourceUrl(request),
  authorization_servers: [mcpPublicOrigin(request)],
  scopes_supported: MCP_SCOPES,
  bearer_methods_supported: ["header"],
});

const oauthPublicRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", async (request, reply) => {
    if (!rateLimit(request.ip || "unknown")) {
      reply.header("Retry-After", "60");
      return reply.code(429).send({ error: "slow_down" });
    }
  });

  app.post("/register", async (request, reply) => {
    try {
      const body = registerSchema.parse(request.body);
      if (
        body.grant_types?.some((grant) => !["authorization_code", "refresh_token"].includes(grant)) ||
        body.response_types?.some((type) => type !== "code")
      ) {
        return reply.code(400).send({ error: "invalid_client_metadata" });
      }
      const client = await registerPublicClient({
        clientName: body.client_name,
        redirectUris: body.redirect_uris,
      });
      return reply.code(201).send({
        client_id: client.clientId,
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        grant_types: client.grantTypes,
        response_types: client.responseTypes,
        token_endpoint_auth_method: client.tokenEndpointAuthMethod,
      });
    } catch (error) {
      return reply.code(400).send({
        error: "invalid_client_metadata",
        error_description: error instanceof Error ? error.message : "Registro inválido",
      });
    }
  });

  app.get("/authorize", async (request, reply) => {
    try {
      const query = request.query as Record<string, unknown>;
      if (
        query.response_type !== "code" ||
        query.code_challenge_method !== "S256" ||
        typeof query.client_id !== "string" ||
        typeof query.redirect_uri !== "string" ||
        typeof query.code_challenge !== "string"
      ) {
        return reply.code(400).send({
          error: "invalid_request",
          error_description: "Se requiere Authorization Code con PKCE S256",
        });
      }
      const scopes = parseScopes(query.scope);
      const requestToken = await createAuthorizationRequest({
        clientId: query.client_id,
        redirectUri: query.redirect_uri,
        state: typeof query.state === "string" ? query.state : undefined,
        scopes,
        codeChallenge: query.code_challenge,
        resource: typeof query.resource === "string" ? query.resource : undefined,
        request,
      });
      return reply.redirect(
        `${mcpPublicOrigin(request)}/mcp/authorize?request=${encodeURIComponent(requestToken)}`,
      );
    } catch (error) {
      return reply.code(400).send({
        error: "invalid_request",
        error_description: error instanceof Error ? error.message : "Pedido inválido",
      });
    }
  });

  app.post("/token", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    try {
      const body = bodyRecord(request.body);
      const clientId = String(body.client_id || "");
      const grantType = String(body.grant_type || "");
      if (!clientId) throw new Error("Falta client_id");
      if (grantType === "authorization_code") {
        const result = await exchangeAuthorizationCode({
          clientId,
          code: String(body.code || ""),
          verifier: String(body.code_verifier || ""),
          redirectUri: String(body.redirect_uri || ""),
          resource: body.resource ? String(body.resource) : undefined,
        });
        return result;
      }
      if (grantType === "refresh_token") {
        const result = await exchangeRefreshToken({
          clientId,
          refreshToken: String(body.refresh_token || ""),
          scopes: body.scope ? parseScopes(body.scope) : undefined,
          resource: body.resource ? String(body.resource) : undefined,
        });
        return result;
      }
      return reply.code(400).send({ error: "unsupported_grant_type" });
    } catch (error) {
      return reply.code(400).send({
        error: "invalid_grant",
        error_description: error instanceof Error ? error.message : "Grant inválido",
      });
    }
  });

  app.post("/revoke", async (request, reply) => {
    const body = bodyRecord(request.body);
    await revokeMcpToken(String(body.token || ""), body.client_id ? String(body.client_id) : undefined);
    return reply.code(200).send();
  });
};

const oauthAccountRoutes: FastifyPluginAsync = async (app) => {
  app.get("/requests/:token", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { token } = z.object({ token: z.string().min(1) }).parse(request.params);
      const result = await getAuthorizationRequest(token);
      if (!result) {
        return reply.code(404).send({ error: "El pedido de autorización venció o no existe", statusCode: 404 });
      }
      return {
        client: { name: result.clientName },
        scopes: result.scopes.map((scope) => ({
          id: scope,
          label: MCP_SCOPE_LABELS[scope as McpScope] || scope,
        })),
      };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/requests/:token/approve", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { token } = z.object({ token: z.string().min(1) }).parse(request.params);
      const redirectUrl = await approveAuthorizationRequest(token, request.user.id);
      return { redirectUrl };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/requests/:token/reject", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { token } = z.object({ token: z.string().min(1) }).parse(request.params);
      const redirectUrl = await rejectAuthorizationRequest(token, request.user.id);
      return { redirectUrl };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/connections", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      reply.header("Cache-Control", "private, no-store");
      return { connections: await listMcpConnections(request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/connections/:id", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      await revokeMcpGrant(id, request.user.id);
      return { ok: true };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export { oauthPublicRoutes, oauthAccountRoutes };
