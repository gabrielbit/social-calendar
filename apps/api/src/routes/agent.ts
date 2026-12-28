import { PassThrough } from "node:stream";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { confirmDelete, dismissDelete } from "../agent/deletion.js";
import { requireAgentEnabled } from "../agent/access.js";
import { prepareTurn, runTurn } from "../agent/run.js";
import { latestThread, saveMessage } from "../agent/thread.js";
import { handleRouteError } from "../lib/route-errors.js";
import { checkRateLimit } from "../services/moderation.js";

const ActionParams = z.object({ actionId: z.string().uuid() });

const agentRoutes: FastifyPluginAsync = async (app) => {
  app.get("/agent/thread", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      return { thread: await latestThread(request.user.id) };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  // Una línea JSON por evento. Se responde con reply.send para conservar los encabezados de CORS.
  app.post("/agent/chat", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await requireAgentEnabled(request.user.id);
      await checkRateLimit(request.user.id, "agent_turn");
      const turn = await prepareTurn(request.user.id, request.jwt, request.body);
      const stream = new PassThrough();
      const abort = new AbortController();
      stream.on("close", () => abort.abort());
      stream.on("error", () => abort.abort());
      void runTurn(
        turn,
        (event) => {
          if (!stream.destroyed) stream.write(`${JSON.stringify(event)}\n`);
        },
        abort.signal,
      )
        .catch((error: unknown) => request.log.error(error))
        .finally(() => stream.end());
      return reply
        .header("Content-Type", "application/x-ndjson; charset=utf-8")
        .header("Cache-Control", "no-store, no-transform")
        .header("X-Accel-Buffering", "no")
        .send(stream);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/agent/actions/:actionId/confirm", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const userId = request.user.id;
      await requireAgentEnabled(userId);
      const { actionId } = ActionParams.parse(request.params);
      const done = await confirmDelete(userId, actionId);
      const message = await saveMessage({
        threadId: done.threadId,
        userId,
        role: "assistant",
        content:
          done.outcome === "deleted"
            ? `Listo, borré ${done.title}.`
            : `Listo, cancelé ${done.title}. Quienes lo tengan en su agenda lo van a ver cancelado.`,
      });
      return { outcome: done.outcome, message };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.post("/agent/actions/:actionId/dismiss", { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      await requireAgentEnabled(request.user.id);
      await dismissDelete(request.user.id, ActionParams.parse(request.params).actionId);
      return { ok: true };
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default agentRoutes;
