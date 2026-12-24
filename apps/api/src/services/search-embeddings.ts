import { env } from "../config.js";

export const SEARCH_EMBEDDING_MODEL = "multilingual-e5-small";
export const SEARCH_EMBEDDING_DIMENSIONS = 384;

export type QueryEmbedding = {
  model: string;
  embedding: number[];
};

function embeddingsUrl(): string {
  return `${env.AI_SERVICE_URL.replace(/\/$/, "")}/v1/embeddings`;
}

function assertVector(vector: unknown): asserts vector is number[] {
  if (!Array.isArray(vector) || vector.length !== SEARCH_EMBEDDING_DIMENSIONS) {
    throw new Error("El vector de consulta no tiene 384 dimensiones");
  }
  if (vector.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    throw new Error("El vector de consulta contiene valores inválidos");
  }
}

/** Pide el vector de la consulta. Si el modelo no está, la búsqueda sigue por texto. */
export async function embedSearchQuery(text: string): Promise<QueryEmbedding | null> {
  const query = text.trim();
  if (!query) return null;

  let response: Response;
  try {
    response = await fetch(embeddingsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.AI_INTERNAL_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ kind: "query", texts: [query] }),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  try {
    const payload = (await response.json()) as {
      model?: string;
      dimensions?: number;
      kind?: string;
      items?: Array<{ embedding?: unknown }>;
    };
    if (payload.model !== SEARCH_EMBEDDING_MODEL) return null;
    if (payload.dimensions !== SEARCH_EMBEDDING_DIMENSIONS) return null;
    if (payload.kind !== "query") return null;
    const embedding = payload.items?.[0]?.embedding;
    assertVector(embedding);
    return { model: payload.model, embedding };
  } catch {
    return null;
  }
}
