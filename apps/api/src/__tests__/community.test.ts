import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import communityRoutes from "../routes/community.js";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase.js", () => ({
  createServiceClient: () => ({ rpc }),
}));

const actor = "a0100000-0000-4000-8000-000000000001";
const other = "a0100000-0000-4000-8000-000000000002";
const app = Fastify();

beforeAll(async () => {
  app.decorate("authenticate", async (request, reply) => {
    if (!request.headers.authorization) return reply.code(401).send();
    request.user = { id: actor } as typeof request.user;
  });
  await app.register(communityRoutes);
});
afterAll(async () => app.close());

describe("permisos de seguimiento", () => {
  const headers = { authorization: "Bearer test" };

  it("no expone seguidores a visitantes ni a otro perfil", async () => {
    const url = `/community/followers/${other}`;
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await app.inject({ url, headers })).statusCode).toBe(403);
    expect((await app.inject({ url: "/community/requests" })).statusCode).toBe(401);
  });

  it("distingue una solicitud pendiente de un seguimiento aceptado", async () => {
    rpc.mockResolvedValueOnce({ data: "pending", error: null });
    const response = await app.inject({
      method: "POST", url: `/community/follow/${other}`, headers, payload: { actorId: other, action: "accept" },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ status: "pending", following: false });
    expect(rpc).toHaveBeenLastCalledWith("change_follow", { p_actor: actor, p_other: other, p_action: "follow" });
  });

  it("resuelve pedidos en nombre del titular autenticado y no del cuerpo", async () => {
    rpc.mockResolvedValueOnce({ data: "following", error: null });
    const response = await app.inject({
      method: "POST", url: `/community/requests/${other}`, headers, payload: { action: "accept", userId: other },
    });
    expect(response.statusCode).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith("change_follow", { p_actor: actor, p_other: other, p_action: "accept" });
    const invalid = await app.inject({
      method: "POST", url: `/community/requests/${other}`, headers, payload: { action: "follow" },
    });
    expect(invalid.statusCode).toBe(400);
  });
});
