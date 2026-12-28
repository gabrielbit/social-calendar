import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { env } from "../config.js";
import { disableAgent, enableAgentBySlug, listAgentUsers, setAgentLimit } from "../agent/access.js";
import { agentConfigured } from "../agent/client.js";
import { handleRouteError } from "../lib/route-errors.js";
import { assertAdmin, isAdmin } from "../services/admin-access.js";
import {
  addAdminBySlug,
  addCatalogSource,
  adminOverview,
  createCatalogPlace,
  listAdmins,
  mergePlaces,
  promotePlaces,
  reassignCatalog,
  removeAdmin,
  removeCatalogSource,
  setPlaceWatch,
  updateReviewCriteria,
} from "../services/catalog-admin.js";
import {
  catalogMinConfidence,
  setCatalogMinConfidence,
  setCatalogSourceSlugs,
} from "../services/catalog-publisher.js";
import { resolveVenueClaim } from "../services/venue-claims.js";
import { lastCatalogRunAt, resolveCatalogReview, runCatalogSync } from "../services/catalog-sync.js";

function catalogTokenOk(header: string | undefined): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  return header.slice("Bearer ".length).trim() === env.CATALOG_INTERNAL_TOKEN;
}

const adminRoutes: FastifyPluginAsync = async (app) => {
  app.get("/admin/status", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      return { admin: await isAdmin(request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/admin/overview", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const overview = await adminOverview();
      return { ...overview, minConfidence: await catalogMinConfidence() };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/reassign", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      return await reassignCatalog(request.user.id);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/admin/places/:venueId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { venueId } = z.object({ venueId: z.string().uuid() }).parse(request.params);
      const body = z.object({ watch: z.boolean() }).parse(request.body);
      await setPlaceWatch(venueId, body.watch);
      return { ok: true };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/places", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const place = await createCatalogPlace(request.body);
      return reply.code(201).send({ place });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/places/promote", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { venueIds } = z
        .object({ venueIds: z.array(z.string().uuid()).min(1).max(200) })
        .parse(request.body);
      return await promotePlaces(venueIds);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/places/:venueId/merge", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { venueId } = z.object({ venueId: z.string().uuid() }).parse(request.params);
      const { intoVenueId } = z.object({ intoVenueId: z.string().uuid() }).parse(request.body);
      return await mergePlaces(venueId, intoVenueId);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/claims/:claimId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { claimId } = z.object({ claimId: z.string().uuid() }).parse(request.params);
      const { action, note } = z
        .object({
          action: z.enum(["approve", "reject"]),
          note: z.string().trim().max(500).nullable().optional(),
        })
        .parse(request.body);
      await resolveVenueClaim(claimId, request.user.id, action === "approve", note);
      return { ok: true };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/places/:venueId/sources", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { venueId } = z.object({ venueId: z.string().uuid() }).parse(request.params);
      const source = await addCatalogSource(venueId, request.body);
      return reply.code(201).send({ source });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/admin/sources/:sourceId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { sourceId } = z.object({ sourceId: z.string().uuid() }).parse(request.params);
      await removeCatalogSource(sourceId);
      return { ok: true };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/admin/criteria", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const body = z
        .object({
          items: z.array(z.object({ key: z.string(), enabled: z.boolean() })),
          minConfidence: z.number().gt(0).max(1).optional(),
        })
        .parse(request.body);
      const criteria = await updateReviewCriteria(body.items);
      const minConfidence =
        body.minConfidence === undefined
          ? await catalogMinConfidence()
          : await setCatalogMinConfidence(body.minConfidence);
      return { criteria, minConfidence };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/admin/users", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      return { admins: await listAdmins() };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/users", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { slug } = z.object({ slug: z.string().min(2).max(64) }).parse(request.body);
      return { admins: await addAdminBySlug(slug, request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/admin/users/:userId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { userId } = z.object({ userId: z.string().uuid() }).parse(request.params);
      return { admins: await removeAdmin(userId, request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/admin/agent-users", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      return { configured: agentConfigured(), users: await listAgentUsers() };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/agent-users", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { slug } = z.object({ slug: z.string().min(2).max(64) }).parse(request.body);
      return { users: await enableAgentBySlug(slug, request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/admin/agent-users/:userId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { userId } = z.object({ userId: z.string().uuid() }).parse(request.params);
      const { monthlyLimitUsd } = z
        .object({ monthlyLimitUsd: z.number().min(0).max(1000, "El tope va de 0 a 1000 dólares") })
        .parse(request.body);
      return { users: await setAgentLimit(userId, monthlyLimitUsd) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/admin/agent-users/:userId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { userId } = z.object({ userId: z.string().uuid() }).parse(request.params);
      return { users: await disableAgent(userId) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/admin/source-slugs", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { slugs } = z.object({ slugs: z.array(z.string().min(2).max(64)).min(1) }).parse(request.body);
      return { slugs: await setCatalogSourceSlugs(slugs) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/sync", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const body = z.object({ venueId: z.string().uuid().optional() }).parse(request.body ?? {});
      return await runCatalogSync({ triggeredBy: request.user.id, venueId: body.venueId });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/admin/reviews/:reviewId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await assertAdmin(request.user.id);
      const { reviewId } = z.object({ reviewId: z.string().uuid() }).parse(request.params);
      const { action, eventId } = z
        .object({
          action: z.enum(["publish", "dismiss", "link"]),
          eventId: z.string().uuid().optional(),
        })
        .parse(request.body);
      return await resolveCatalogReview(reviewId, action, request.user.id, eventId);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/internal/catalog/sync", async (request, reply) => {
    try {
      if (!catalogTokenOk(request.headers.authorization)) {
        return reply.code(401).send({ error: "Token interno inválido", statusCode: 401 });
      }
      return await runCatalogSync();
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/internal/catalog/status", async (request, reply) => {
    try {
      if (!catalogTokenOk(request.headers.authorization)) {
        return reply.code(401).send({ error: "Token interno inválido", statusCode: 401 });
      }
      return { lastRunAt: await lastCatalogRunAt() };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default adminRoutes;
