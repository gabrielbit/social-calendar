import type { FastifyPluginAsync } from "fastify";
import { calendarAvailability } from "../services/calendar-sync.js";

const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async () => ({ ok: true, calendar: calendarAvailability() }));
};

export default healthRoutes;
