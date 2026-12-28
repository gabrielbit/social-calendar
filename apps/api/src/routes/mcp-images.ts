import type { FastifyPluginAsync } from "fastify";
import { handleRouteError } from "../lib/route-errors.js";
import { MAX_EVENT_IMAGE_BYTES } from "../mcp/media.js";
import { publicImageUploadStatus, storeImageUpload } from "../mcp/image-uploads.js";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/octet-stream"];

const mcpImageRoutes: FastifyPluginAsync = async (app) => {
  for (const type of IMAGE_TYPES) {
    app.addContentTypeParser(type, { parseAs: "buffer", bodyLimit: MAX_EVENT_IMAGE_BYTES }, (_request, body, done) => {
      done(null, body);
    });
  }

  app.get("/mcp/event-images/:token", async (request, reply) => {
    try {
      const { token } = request.params as { token: string };
      return await publicImageUploadStatus(token);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });

  app.put("/mcp/event-images/:token", async (request, reply) => {
    try {
      const { token } = request.params as { token: string };
      const body = request.body;
      if (!Buffer.isBuffer(body)) {
        return reply.code(400).send({ error: "Mandá el archivo de imagen", statusCode: 400 });
      }
      return await storeImageUpload(token, body);
    } catch (error) {
      return handleRouteError(reply, error);
    }
  });
};

export default mcpImageRoutes;
