import { CreateEventSchema } from "@agenda/domain";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import { createServiceClient } from "../lib/supabase.js";
import { checkRateLimit } from "../services/moderation.js";
import {
  cancelOccurrence,
  createEvent,
  listAgendaOccurrences,
  PublisherSchema,
  RecurrenceScopeSchema,
  updateEvent,
} from "../services/events.js";
import { assertNoRepostMatches, findRepostMatches } from "../services/event-repost-matches.js";

const ManualEventSchema = CreateEventSchema.extend({
  title: z.string().trim().min(1).max(200),
  publisher: PublisherSchema,
  independent: z.boolean().optional(),
});

const RepostMatchQuerySchema = CreateEventSchema.pick({
  title: true,
  descriptionHtml: true,
  startsAt: true,
  endsAt: true,
  allDay: true,
  timezone: true,
  venueId: true,
  locationLabel: true,
  onlineUrl: true,
  siteUrl: true,
  ticketsUrl: true,
  locationMode: true,
  linkedBirthday: true,
  editorialStatus: true,
}).extend({
  title: z.string().trim().min(1).max(200),
});

const eventsRoutes: FastifyPluginAsync = async (app) => {
  app.post("/events/repost-matches", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = RepostMatchQuerySchema.parse(request.body);
      const matches = await findRepostMatches(request.user.id, body);
      return { matches };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/events", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { publisher, independent, ...body } = ManualEventSchema.parse(request.body);
      await assertNoRepostMatches(request.user.id, body, { independent: Boolean(independent) });
      await checkRateLimit(request.user.id, "create_event");
      const result = await createEvent(request.user.id, body, publisher, { independent: Boolean(independent) });
      return reply.code(201).send(result);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.patch("/events/:eventId", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { eventId } = z.object({ eventId: z.string().uuid() }).parse(request.params);
      const result = await updateEvent(request.user.id, eventId, request.body as Record<string, unknown>);
      return result;
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/events/occurrences/:occurrenceId/cancel", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { occurrenceId } = z.object({ occurrenceId: z.string().uuid() }).parse(request.params);
      const { scope } = z
        .object({ scope: RecurrenceScopeSchema.default("this") })
        .parse(request.body ?? {});
      const occurrence = await cancelOccurrence(request.user.id, occurrenceId, scope);
      return { occurrence };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.get("/agendas/:agendaId/occurrences", async (request, reply) => {
    try {
      const params = z
        .object({
          agendaId: z.string().uuid(),
        })
        .parse(request.params);

      const query = z
        .object({
          from: z.string().datetime({ offset: true }),
          to: z.string().datetime({ offset: true }),
        })
        .parse(request.query);

      let jwt: string | undefined;
      if (request.headers.authorization?.startsWith("Bearer ")) {
        const token = request.headers.authorization.slice("Bearer ".length).trim();
        const { data } = await createServiceClient().auth.getUser(token);
        if (data.user) jwt = token;
      }

      reply.header("Cache-Control", "private, no-store");
      const occurrences = await listAgendaOccurrences({
        agendaId: params.agendaId,
        from: query.from,
        to: query.to,
        jwt,
      });

      return { occurrences };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default eventsRoutes;
