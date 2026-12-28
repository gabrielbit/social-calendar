import cors from "@fastify/cors";
import formbody from "@fastify/formbody";
import sensible from "@fastify/sensible";
import Fastify, { type FastifyServerOptions } from "fastify";
import { corsOrigins, env } from "./config.js";
import authPlugin from "./plugins/auth.js";
import activityRoutes from "./routes/activity.js";
import adminRoutes from "./routes/admin.js";
import agentRoutes from "./routes/agent.js";
import calendarRoutes from "./routes/calendar.js";
import communityRoutes from "./routes/community.js";
import eventsRoutes from "./routes/events.js";
import healthRoutes from "./routes/health.js";
import ingestRoutes from "./routes/ingest.js";
import mcpRoutes from "./routes/mcp.js";
import mcpImageRoutes from "./routes/mcp-images.js";
import moderationRoutes from "./routes/moderation.js";
import { oauthAccountRoutes, oauthPublicRoutes } from "./routes/oauth.js";
import profilesRoutes from "./routes/profiles.js";
import rsvpRoutes from "./routes/rsvp.js";
import placesRoutes from "./routes/places.js";
import searchRoutes from "./routes/search.js";
import venuesRoutes from "./routes/venues.js";

export async function buildApp(opts: FastifyServerOptions = {}) {
  const app = Fastify({
    logger: true,
    bodyLimit: 12 * 1024 * 1024,
    ...opts,
  });

  await app.register(sensible);
  await app.register(formbody);
  await app.register(cors, {
    origin: corsOrigins(env.CORS_ORIGIN),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "Accept",
      "MCP-Protocol-Version",
      "Mcp-Session-Id",
    ],
    exposedHeaders: ["WWW-Authenticate", "Mcp-Session-Id"],
  });
  await app.register(authPlugin);

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const err = error as { statusCode?: number; message?: string };
    const statusCode = err.statusCode ?? 500;
    reply.code(statusCode).send({
      error:
        statusCode >= 500 && statusCode !== 503
          ? "Internal server error"
          : (err.message ?? "Internal server error"),
      statusCode,
    });
  });

  await app.register(healthRoutes);
  await app.register(mcpRoutes);
  await app.register(oauthPublicRoutes, { prefix: "/oauth" });

  await app.register(
    async (api) => {
      await api.register(profilesRoutes);
      await api.register(eventsRoutes);
      await api.register(searchRoutes);
      await api.register(communityRoutes);
      await api.register(rsvpRoutes);
      await api.register(ingestRoutes);
      await api.register(calendarRoutes);
      await api.register(placesRoutes);
      await api.register(venuesRoutes);
      await api.register(moderationRoutes);
      await api.register(activityRoutes);
      await api.register(agentRoutes);
      await api.register(adminRoutes);
      await api.register(oauthAccountRoutes, { prefix: "/oauth" });
      await api.register(mcpImageRoutes);
    },
    { prefix: "/api" },
  );

  return app;
}
