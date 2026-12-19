import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import {
  addAgendaSource,
  blockAggregation,
  changeFollow,
  listFollowers,
  pinEvent,
} from "../services/community.js";

const communityRoutes: FastifyPluginAsync = async (app) => {
  app.post("/community/follow/:profileId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
      const result = await changeFollow(request.user.id, profileId, "follow");
      return reply.code(201).send(result);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/community/follow/:profileId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
      return await changeFollow(request.user.id, profileId, "unfollow");
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/community/requests", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      reply.header("Cache-Control", "private, no-store");
      return { requests: await listFollowers(request.user.id, true) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/community/requests/:profileId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
      const { action } = z.object({ action: z.enum(["accept", "reject"]) }).parse(request.body);
      return await changeFollow(request.user.id, profileId, action);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.delete("/community/followers/:profileId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
      return await changeFollow(request.user.id, profileId, "remove");
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/community/agenda-sources", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = z
        .object({
          agendaId: z.string().uuid(),
          sourceProfileId: z.string().uuid().optional(),
          tagSlugs: z.array(z.string()).default([]),
          mode: z.enum(["all_public", "tags_intersection"]).default("all_public"),
          enabled: z.boolean().default(true),
        })
        .parse(request.body);

      const source = await addAgendaSource(request.jwt, body.agendaId, body);
      return reply.code(201).send({ source });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/community/pins", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const pin = await pinEvent(request.jwt, request.body as unknown);
      return reply.code(201).send({ pin });
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/community/blocks", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const result = await blockAggregation(request.user.id, request.body as unknown);
      return reply.code(201).send(result);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/community/followers/:profileId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
      if (profileId !== request.user.id) throw new Error("Forbidden");
      reply.header("Cache-Control", "private, no-store");
      const followers = await listFollowers(request.user.id);
      return { followers };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default communityRoutes;
