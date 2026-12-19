import type { FastifyRequest } from "fastify";
import { corsOrigins, env } from "../config.js";

function allowedHosts() {
  const hosts = new Set(["localhost", "127.0.0.1"]);
  for (const origin of [env.APP_URL, ...corsOrigins(env.CORS_ORIGIN)]) {
    try {
      hosts.add(new URL(origin).hostname);
    } catch {
      // ignore malformed origins
    }
  }
  return hosts;
}

export function mcpPublicOrigin(request?: FastifyRequest): string {
  const forwarded = request?.headers["x-forwarded-host"];
  const hostHeader = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : "";
  if (hostHeader) {
    const hostname = hostHeader.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
    if (allowedHosts().has(hostname)) {
      const protoHeader = request?.headers["x-forwarded-proto"];
      const proto =
        typeof protoHeader === "string" && protoHeader.split(",")[0]?.trim() === "https"
          ? "https"
          : "http";
      return `${proto}://${hostHeader}`.replace(/\/$/, "");
    }
  }
  return env.APP_URL.replace(/\/$/, "");
}

export function mcpResourceUrl(request?: FastifyRequest): string {
  return `${mcpPublicOrigin(request)}/mcp`;
}
