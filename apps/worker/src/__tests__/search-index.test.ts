import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const EVENT_ID = "11111111-1111-1111-1111-111111111111";

function vector(seed: number): number[] {
  return Array.from({ length: 384 }, (_, index) => (index === 0 ? seed : 0));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("indexEventSearch", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    process.env.CALENDAR_SYNC_ENABLED = "false";
    process.env.AI_SERVICE_URL = "http://localhost:8000";
    process.env.AI_INTERNAL_TOKEN = "dev-ai-token";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("pide embeddings de documento y aplica el vector si el hash sigue vigente", async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "search_index_prepare") {
        return {
          data: {
            eventId: EVENT_ID,
            deleted: false,
            contentHash: "abc",
            documentText: "Milonga en Almagro\nCon DJ Coco",
          },
          error: null,
        };
      }
      if (name === "search_index_apply_embedding") return { data: true, error: null };
      throw new Error(`rpc inesperada: ${name}`);
    });

    vi.doMock("../lib/supabase.js", () => ({ getSupabase: () => ({ rpc }) }));
    vi.doMock("../config.js", () => ({
      loadConfig: () => ({
        AI_SERVICE_URL: "http://localhost:8000",
        AI_INTERNAL_TOKEN: "dev-ai-token",
        SEARCH_INDEX_BATCH_SIZE: 8,
        LOG_LEVEL: "error",
      }),
    }));

    const fetchMock = vi.fn(async () =>
      jsonResponse({
        model: "multilingual-e5-small",
        dimensions: 384,
        kind: "document",
        items: [{ embedding: vector(1), chunks: [{ index: 0, text: "Milonga", embedding: vector(1) }] }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { indexEventSearch } = await import("../jobs/search-index.js");
    await indexEventSearch({ eventId: EVENT_ID });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/v1/embeddings",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ kind: "document", texts: ["Milonga en Almagro\nCon DJ Coco"] }),
      }),
    );
    expect(rpc).toHaveBeenCalledWith(
      "search_index_apply_embedding",
      expect.objectContaining({ p_event_id: EVENT_ID, p_content_hash: "abc", p_model: "multilingual-e5-small" }),
    );
  });

  it("deja el texto indexado y reintenta si el modelo falla", async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "search_index_prepare") {
        return {
          data: { deleted: false, contentHash: "abc", documentText: "Clase de tango" },
          error: null,
        };
      }
      if (name === "search_index_mark_embedding_error") return { data: null, error: null };
      throw new Error(`rpc inesperada: ${name}`);
    });
    vi.doMock("../lib/supabase.js", () => ({ getSupabase: () => ({ rpc }) }));
    vi.doMock("../config.js", () => ({
      loadConfig: () => ({
        AI_SERVICE_URL: "http://localhost:8000",
        AI_INTERNAL_TOKEN: "dev-ai-token",
        SEARCH_INDEX_BATCH_SIZE: 8,
        LOG_LEVEL: "error",
      }),
    }));
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "unavailable" }, 503)));

    const { indexEventSearch } = await import("../jobs/search-index.js");
    await expect(indexEventSearch({ eventId: EVENT_ID })).rejects.toThrow(/modelo local/);
    expect(rpc).toHaveBeenCalledWith("search_index_prepare", { p_event_id: EVENT_ID });
    expect(rpc).toHaveBeenCalledWith(
      "search_index_mark_embedding_error",
      expect.objectContaining({ p_event_id: EVENT_ID }),
    );
    expect(rpc).not.toHaveBeenCalledWith("search_index_apply_embedding", expect.anything());
  });

  it("rechaza un vector si el contenido cambió mientras se calculaba", async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "search_index_prepare") {
        return {
          data: { deleted: false, contentHash: "old", documentText: "Texto viejo" },
          error: null,
        };
      }
      if (name === "search_index_apply_embedding") return { data: false, error: null };
      if (name === "search_index_mark_embedding_error") return { data: null, error: null };
      throw new Error(`rpc inesperada: ${name}`);
    });
    vi.doMock("../lib/supabase.js", () => ({ getSupabase: () => ({ rpc }) }));
    vi.doMock("../config.js", () => ({
      loadConfig: () => ({
        AI_SERVICE_URL: "http://localhost:8000",
        AI_INTERNAL_TOKEN: "dev-ai-token",
        SEARCH_INDEX_BATCH_SIZE: 8,
        LOG_LEVEL: "error",
      }),
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          model: "multilingual-e5-small",
          dimensions: 384,
          kind: "document",
          items: [{ embedding: vector(0.5), chunks: [{ index: 0, text: "Texto viejo", embedding: vector(0.5) }] }],
        }),
      ),
    );

    const { indexEventSearch } = await import("../jobs/search-index.js");
    await expect(indexEventSearch({ eventId: EVENT_ID })).rejects.toThrow(/obsoleto/);
  });
});

describe("backfillEventSearch", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("indexa un lote histórico y reencola si queda trabajo", async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "search_index_ensure_text") return { data: 0, error: null };
      if (name === "search_index_pending") {
        return {
          data: [{ event_id: EVENT_ID, content_hash: "abc", document_text: "Taller de cerámica" }],
          error: null,
        };
      }
      if (name === "search_index_apply_embedding") return { data: true, error: null };
      if (name === "search_index_needs_work") return { data: true, error: null };
      if (name === "search_index_enqueue_backfill") return { data: null, error: null };
      throw new Error(`rpc inesperada: ${name}`);
    });
    vi.doMock("../lib/supabase.js", () => ({ getSupabase: () => ({ rpc }) }));
    vi.doMock("../config.js", () => ({
      loadConfig: () => ({
        AI_SERVICE_URL: "http://localhost:8000",
        AI_INTERNAL_TOKEN: "dev-ai-token",
        SEARCH_INDEX_BATCH_SIZE: 8,
        LOG_LEVEL: "error",
      }),
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          model: "multilingual-e5-small",
          dimensions: 384,
          kind: "document",
          items: [
            {
              embedding: vector(0.2),
              chunks: [{ index: 0, text: "Taller de cerámica", embedding: vector(0.2) }],
            },
          ],
        }),
      ),
    );

    const { backfillEventSearch } = await import("../jobs/search-index.js");
    await expect(backfillEventSearch()).resolves.toEqual({ embedded: 1, remaining: true });
    expect(rpc).toHaveBeenCalledWith("search_index_enqueue_backfill");
  });
});
