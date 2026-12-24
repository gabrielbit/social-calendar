import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { handleRouteError } from "../lib/route-errors.js";
import {
  calendarStatus, disconnectCalendar, dismissOffer, finishCalendar, providers, setGoingSync, startCalendar,
} from "../services/calendar-sync.js";

const params = z.object({ provider: z.enum(providers) });
const context = z.object({ occurrenceId: z.string().uuid().optional() });
const callback = z.object({
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().min(1).max(8192).optional(),
});

const calendarRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", app.authenticate);
  app.addHook("onRequest", async (_, reply) => { reply.header("Cache-Control", "no-store"); });
  app.setErrorHandler((error, _, reply) => handleRouteError(reply, error));

  app.get("/calendar/status", async (req) =>
    calendarStatus(req.user.id, context.parse(req.query).occurrenceId));

  app.post("/calendar/dismiss", async (req) => dismissOffer(req.user.id));

  app.post("/calendar/:provider/connect", async (req) => {
    const { email, occurrenceId, syncGoing } = context.extend({
      email: z.string().trim().email().max(254),
      syncGoing: z.boolean(),
    }).parse(req.body);
    return startCalendar(req.user.id, params.parse(req.params).provider, email, syncGoing, occurrenceId);
  });

  app.post("/calendar/:provider/callback", async (req) => {
    const { state, code } = callback.parse(req.body);
    return finishCalendar(req.user.id, params.parse(req.params).provider, state, code);
  });

  app.post("/calendar/:provider/going-sync", async (req) => {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    return setGoingSync(req.user.id, params.parse(req.params).provider, enabled);
  });

  app.post("/calendar/:provider/disconnect", async (req) => {
    const { cleanup } = z.object({ cleanup: z.boolean() }).parse(req.body);
    return disconnectCalendar(req.user.id, params.parse(req.params).provider, cleanup);
  });
};

export default calendarRoutes;
