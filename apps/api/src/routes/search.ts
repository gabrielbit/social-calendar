import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import {
  checkSearchRateLimit,
  resolveSearchSession,
  searchEvents,
} from "../services/search.js";

const SearchQuerySchema = z.object({
  q: z.string().max(200).optional().default(""),
  when: z.enum(["upcoming", "past"]).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  timezone: z.string().max(80).optional(),
  zone: z.string().max(120).optional(),
  tag: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(40).optional(),
});

const searchRoutes: FastifyPluginAsync = async (app) => {
  app.get("/search", { logLevel: "warn" }, async (request, reply) => {
    try {
      const query = SearchQuerySchema.parse(request.query);
      const session = await resolveSearchSession(request.headers.authorization);
      const rateKey = session ? `user:${session.userId}` : `ip:${request.ip || "unknown"}`;
      if (!checkSearchRateLimit(rateKey)) {
        reply.header("Retry-After", "60");
        return reply.code(429).send({ error: "Rate limit exceeded for search", statusCode: 429 });
      }

      reply.header("Cache-Control", "private, no-store");
      reply.header("Vary", "Authorization");
      return await searchEvents({
        query: query.q,
        when: query.when,
        from: query.from,
        to: query.to,
        timezone: query.timezone,
        zone: query.zone,
        tag: query.tag,
        limit: query.limit,
        jwt: session?.jwt,
      });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default searchRoutes;
