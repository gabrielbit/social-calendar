import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import { createServiceClient } from "../lib/supabase.js";
import { checkRateLimit } from "../services/moderation.js";
import { cancelVenueClaim, createVenueClaim, myVenueClaim } from "../services/venue-claims.js";
import {
  createVenue,
  followVenue,
  getVenue,
  listVenueOccurrences,
  searchVenues,
  unfollowVenue,
  updateVenue,
} from "../services/venues.js";

async function resolveViewer(request: FastifyRequest): Promise<{ id?: string; jwt?: string }> {
  if (!request.headers.authorization?.startsWith("Bearer ")) return {};
  const jwt = request.headers.authorization.slice("Bearer ".length).trim();
  const { data } = await createServiceClient().auth.getUser(jwt);
  if (!data.user) return {};
  return { id: data.user.id, jwt };
}

const venuesRoutes: FastifyPluginAsync = async (app) => {
  app.get("/venues/search", async (request, reply) => {
    try {
      const query = z
        .object({
          q: z.string().max(200).optional(),
          googlePlaceId: z.string().max(200).optional(),
          limit: z.coerce.number().int().min(1).max(20).optional(),
        })
        .parse(request.query);
      const viewer = await resolveViewer(request);
      reply.header("Cache-Control", "private, no-store");
      const venues = await searchVenues(viewer.id, query);
      return { venues };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/venues", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await checkRateLimit(request.user.id, "create_venue");
      const { venue, created } = await createVenue(request.user.id, request.body as never);
      return reply.code(created ? 201 : 200).send({ venue, created });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/venues/:venueRef", async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      const viewer = await resolveViewer(request);
      reply.header("Cache-Control", "private, no-store");
      const venue = await getVenue(venueRef, viewer.id);
      if (!venue) return reply.code(404).send({ error: "Venue not found", statusCode: 404 });
      return { venue };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/venues/:venueRef", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      const venue = await updateVenue(request.user.id, venueRef, request.body as never);
      return { venue };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/venues/:venueRef/occurrences", async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      const query = z
        .object({
          from: z.string().datetime({ offset: true }).optional(),
          to: z.string().datetime({ offset: true }).optional(),
        })
        .parse(request.query);
      const viewer = await resolveViewer(request);
      reply.header("Cache-Control", "private, no-store");
      const from = query.from ?? new Date().toISOString();
      const to = query.to ?? new Date(Date.parse(from) + 60 * 24 * 60 * 60 * 1000).toISOString();
      const occurrences = await listVenueOccurrences(venueRef, viewer, from, to);
      return { occurrences };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/venues/:venueRef/claim", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      reply.header("Cache-Control", "private, no-store");
      return { claim: await myVenueClaim(request.user.id, venueRef) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/venues/:venueRef/claim", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      await checkRateLimit(request.user.id, "claim_venue");
      const claim = await createVenueClaim(request.user.id, venueRef, request.body as never);
      return reply.code(201).send({ claim });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/venues/:venueRef/claim", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      await cancelVenueClaim(request.user.id, venueRef);
      return { claim: null };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/venues/:venueRef/follow", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      const result = await followVenue(request.user.id, venueRef);
      return reply.code(201).send(result);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/venues/:venueRef/follow", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { venueRef } = z.object({ venueRef: z.string() }).parse(request.params);
      return await unfollowVenue(request.user.id, venueRef);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default venuesRoutes;
