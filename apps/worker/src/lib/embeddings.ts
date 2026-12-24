import { loadConfig } from "../config.js";

export const SEARCH_EMBEDDING_MODEL = "multilingual-e5-small";
export const SEARCH_EMBEDDING_DIMENSIONS = 384;
export const SEARCH_EMBEDDING_MAX_TEXTS = 32;

export type EmbeddingChunk = {
  index: number;
  text: string;
  embedding: number[];
};

export type DocumentEmbedding = {
  embedding: number[];
  chunks: EmbeddingChunk[];
};

export type EmbeddingsResponse = {
  model: string;
  dimensions: number;
  kind: "document" | "query";
  items: DocumentEmbedding[];
};

function embeddingsUrl(): string {
  return `${loadConfig().AI_SERVICE_URL.replace(/\/$/, "")}/v1/embeddings`;
}

function assertVector(vector: unknown, label: string): asserts vector is number[] {
  if (!Array.isArray(vector) || vector.length !== SEARCH_EMBEDDING_DIMENSIONS) {
    throw new Error(`${label} no tiene ${SEARCH_EMBEDDING_DIMENSIONS} dimensiones`);
  }
  if (vector.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    throw new Error(`${label} contiene valores inválidos`);
  }
}

export async function embedDocuments(texts: string[]): Promise<EmbeddingsResponse> {
  if (texts.length === 0) {
    return {
      model: SEARCH_EMBEDDING_MODEL,
      dimensions: SEARCH_EMBEDDING_DIMENSIONS,
      kind: "document",
      items: [],
    };
  }
  if (texts.length > SEARCH_EMBEDDING_MAX_TEXTS) {
    throw new Error(`El lote de embeddings supera ${SEARCH_EMBEDDING_MAX_TEXTS} textos`);
  }
  for (const [index, text] of texts.entries()) {
    if (!text.trim()) throw new Error(`texts[${index}] está vacío`);
  }

  const env = loadConfig();
  let response: Response;
  try {
    response = await fetch(embeddingsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.AI_INTERNAL_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ kind: "document", texts }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`El servicio de embeddings no está disponible: ${message}`);
  }

  if (response.status === 503) {
    throw new Error("El modelo local de embeddings no está disponible");
  }
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Embeddings HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  const payload = (await response.json()) as EmbeddingsResponse;
  if (payload.model !== SEARCH_EMBEDDING_MODEL) {
    throw new Error(`Modelo de embeddings inesperado: ${payload.model}`);
  }
  if (payload.dimensions !== SEARCH_EMBEDDING_DIMENSIONS) {
    throw new Error(`Dimensiones inesperadas: ${payload.dimensions}`);
  }
  if (payload.kind !== "document") {
    throw new Error("El índice requiere embeddings de documento");
  }
  if (!Array.isArray(payload.items) || payload.items.length !== texts.length) {
    throw new Error("El servicio de embeddings devolvió un lote incompleto");
  }

  for (const [index, item] of payload.items.entries()) {
    assertVector(item.embedding, `items[${index}].embedding`);
    if (!Array.isArray(item.chunks) || item.chunks.length === 0) {
      throw new Error(`items[${index}] no trajo fragmentos`);
    }
    for (const [chunkIndex, chunk] of item.chunks.entries()) {
      assertVector(chunk.embedding, `items[${index}].chunks[${chunkIndex}].embedding`);
    }
  }

  return payload;
}
