import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import searchRoutes from "../routes/search.js";
import { resetSearchRateLimit, searchEvents } from "../services/search.js";
import { createServiceClient, createUserClient } from "../lib/supabase.js";

vi.mock("../lib/supabase.js", () => ({
  createServiceClient: vi.fn(),
  createUserClient: vi.fn(),
}));

const rpc = vi.fn();
const getUser = vi.fn();

function vector(): number[] {
  return Array.from({ length: 384 }, (_, index) => (index === 0 ? 1 : 0));
}

describe("búsqueda compartida", () => {
  beforeEach(() => {
    resetSearchRateLimit();
    rpc.mockReset();
    getUser.mockReset();
    vi.mocked(createUserClient).mockReturnValue({ rpc } as never);
    vi.mocked(createServiceClient).mockReturnValue({ auth: { getUser } } as never);
    rpc.mockResolvedValue({
      data: [
        {
          occurrence_id: "11111111-1111-4111-8111-111111111111",
          event_id: "22222222-2222-4222-8222-222222222222",
          title: "Clase de tango",
          starts_at: "2026-11-12T22:00:00.000Z",
          ends_at: "2026-11-13T00:00:00.000Z",
          all_day: false,
          timezone: "America/Argentina/Buenos_Aires",
          cover_image_url: null,
          author_slug: "casa-almagro",
          author_name: "Casa Almagro",
          zone: "Almagro",
          tag_slugs: ["tango"],
          venue_name: "Club Almagro",
          venue_slug: "club-almagro",
          relevance: 0.03,
          memory_kind: "going",
          memory_label: "Marcaste Voy",
        },
      ],
      error: null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("usa el cliente de la sesión y no service_role para consultar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            model: "multilingual-e5-small",
            dimensions: 384,
            kind: "query",
            items: [{ embedding: vector(), chunks: [] }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const result = await searchEvents({
      query: "clase en Almagro",
      jwt: "session-jwt",
      timezone: "America/Argentina/Buenos_Aires",
      now: new Date("2026-12-24T15:00:00.000Z"),
    });

    expect(createUserClient).toHaveBeenCalledWith("session-jwt");
    expect(createServiceClient).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      "search_events",
      expect.objectContaining({
        p_query: "clase en Almagro",
        p_embedding: vector(),
      }),
    );
    expect(result.personalized).toBe(true);
    expect(result.results[0]?.memoryLabel).toBe("Marcaste Voy");
    expect(JSON.stringify(result)).not.toMatch(/asist/i);
  });

  it("sigue por texto si el modelo no está", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    const result = await searchEvents({
      query: "Almagro",
      timezone: "America/Argentina/Buenos_Aires",
      now: new Date("2026-12-24T15:00:00.000Z"),
    });
    expect(createUserClient).toHaveBeenCalledWith("test-anon-key");
    expect(rpc).toHaveBeenCalledWith(
      "search_events",
      expect.objectContaining({ p_query: "Almagro", p_embedding: null }),
    );
    expect(result.textOnly).toBe(true);
    expect(result.personalized).toBe(false);
  });

  it("no personaliza sin sesión y no cachea resultados", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    const app = Fastify();
    await app.register(searchRoutes);
    const response = await app.inject({ url: "/search?q=Almagro" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.json().personalized).toBe(false);
    expect(createUserClient).toHaveBeenCalledWith("test-anon-key");
    await app.close();
  });

  it("resuelve la sesión con el bearer y limita el uso", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    const app = Fastify();
    await app.register(searchRoutes);
    const headers = { authorization: "Bearer session-jwt" };
    for (let i = 0; i < 30; i += 1) {
      const ok = await app.inject({ url: "/search?q=tango", headers });
      expect(ok.statusCode).toBe(200);
    }
    const limited = await app.inject({ url: "/search?q=tango", headers });
    expect(limited.statusCode).toBe(429);
    expect(createUserClient).toHaveBeenCalledWith("session-jwt");
    await app.close();
  });
});
