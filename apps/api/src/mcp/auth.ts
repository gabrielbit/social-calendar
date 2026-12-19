import type { FastifyReply, FastifyRequest } from "fastify";
import { verifyMcpAccessToken, type McpIdentity } from "../oauth/service.js";
import { mcpPublicOrigin, mcpResourceUrl } from "../oauth/urls.js";

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 120;
const counters = new Map<string, { startedAt: number; count: number }>();

function bearer(request: FastifyRequest) {
  const header = request.headers.authorization;
  return typeof header === "string" && header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
}

export async function requireMcpAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<McpIdentity | null> {
  const length = Number(request.headers["content-length"] || 0);
  if (length > MAX_BODY_BYTES) {
    await reply.code(413).send({ error: "payload_too_large" });
    return null;
  }

  const token = bearer(request);
  const identity = token ? await verifyMcpAccessToken(token) : null;
  if (!identity) {
    reply.header(
      "WWW-Authenticate",
      `Bearer resource_metadata="${mcpPublicOrigin(request)}/.well-known/oauth-protected-resource"`,
    );
    await reply.code(401).send({ error: "invalid_token" });
    return null;
  }

  if (
    identity.resource &&
    identity.resource.replace(/\/$/, "") !== mcpResourceUrl(request) &&
    identity.resource.replace(/\/$/, "") !== mcpResourceUrl()
  ) {
    await reply.code(401).send({ error: "invalid_token", error_description: "Resource incorrecto" });
    return null;
  }

  const now = Date.now();
  const current = counters.get(identity.tokenId);
  const bucket =
    !current || now - current.startedAt >= RATE_WINDOW_MS ? { startedAt: now, count: 0 } : current;
  bucket.count += 1;
  counters.set(identity.tokenId, bucket);
  if (bucket.count > RATE_LIMIT) {
    reply.header("Retry-After", "60");
    await reply.code(429).send({ error: "rate_limit_exceeded" });
    return null;
  }

  return identity;
}
