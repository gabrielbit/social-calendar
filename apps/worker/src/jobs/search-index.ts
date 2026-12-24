import { z } from "zod";
import { loadConfig } from "../config.js";
import { embedDocuments, SEARCH_EMBEDDING_MODEL } from "../lib/embeddings.js";
import { log } from "../lib/logger.js";
import { getSupabase } from "../lib/supabase.js";

const eventPayload = z.object({ eventId: z.string().uuid() });

type PreparedDocument = {
  eventId?: string;
  deleted?: boolean;
  contentHash?: string;
  documentText?: string;
};

type PendingDocument = {
  event_id: string;
  content_hash: string;
  document_text: string;
};

function asPrepared(data: unknown): PreparedDocument {
  if (!data || typeof data !== "object") return {};
  return data as PreparedDocument;
}

async function markEmbeddingError(eventId: string, message: string): Promise<void> {
  const { error } = await getSupabase().rpc("search_index_mark_embedding_error", {
    p_event_id: eventId,
    p_error: message,
  });
  if (error) {
    log("warn", "No se pudo registrar el fallo de embeddings", { eventId, error: error.message });
  }
}

async function applyEmbedding(
  eventId: string,
  contentHash: string,
  embedding: number[],
  chunks: Array<{ index: number; text: string; embedding: number[] }>,
): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("search_index_apply_embedding", {
    p_event_id: eventId,
    p_content_hash: contentHash,
    p_model: SEARCH_EMBEDDING_MODEL,
    p_embedding: embedding,
    p_chunks: chunks,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

export async function indexEventSearch(payload: unknown): Promise<void> {
  const { eventId } = eventPayload.parse(payload);
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("search_index_prepare", { p_event_id: eventId });
  if (error) throw new Error(error.message);

  const prepared = asPrepared(data);
  if (prepared.deleted) {
    log("info", "Evento ausente; se quitó del índice", { eventId });
    return;
  }
  if (!prepared.contentHash || !prepared.documentText?.trim()) {
    throw new Error("El documento de búsqueda quedó vacío");
  }

  try {
    const embedded = await embedDocuments([prepared.documentText]);
    const item = embedded.items[0]!;
    const applied = await applyEmbedding(eventId, prepared.contentHash, item.embedding, item.chunks);
    if (!applied) {
      throw new Error("contenido obsoleto");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markEmbeddingError(eventId, message);
    throw err;
  }
}

export async function backfillEventSearch(): Promise<{ embedded: number; remaining: boolean }> {
  const supabase = getSupabase();
  const batchSize = loadConfig().SEARCH_INDEX_BATCH_SIZE;

  const { error: ensureError } = await supabase.rpc("search_index_ensure_text", { p_limit: 50 });
  if (ensureError) throw new Error(ensureError.message);

  const { data, error } = await supabase.rpc("search_index_pending", {
    p_model: SEARCH_EMBEDDING_MODEL,
    p_limit: batchSize,
  });
  if (error) throw new Error(error.message);

  const pending = (data ?? []) as PendingDocument[];
  if (pending.length === 0) {
    const { data: needsWork, error: needsError } = await supabase.rpc("search_index_needs_work", {
      p_model: SEARCH_EMBEDDING_MODEL,
    });
    if (needsError) throw new Error(needsError.message);
    return { embedded: 0, remaining: needsWork === true };
  }

  try {
    const embedded = await embedDocuments(pending.map((row) => row.document_text));
    let appliedCount = 0;
    for (const [index, row] of pending.entries()) {
      const item = embedded.items[index]!;
      const applied = await applyEmbedding(row.event_id, row.content_hash, item.embedding, item.chunks);
      if (!applied) {
        log("info", "Documento obsoleto durante la carga histórica", { eventId: row.event_id });
        continue;
      }
      appliedCount += 1;
    }

    const { data: needsWork, error: needsError } = await supabase.rpc("search_index_needs_work", {
      p_model: SEARCH_EMBEDDING_MODEL,
    });
    if (needsError) throw new Error(needsError.message);
    const remaining = needsWork === true;
    if (remaining) {
      const { error: enqueueError } = await supabase.rpc("search_index_enqueue_backfill");
      if (enqueueError) throw new Error(enqueueError.message);
    }
    return { embedded: appliedCount, remaining };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    for (const row of pending) {
      await markEmbeddingError(row.event_id, message);
    }
    throw err;
  }
}

let nextRecovery = 0;
const RECOVERY_EVERY_MS = 60_000;

export async function maybeRecoverSearchIndex(): Promise<void> {
  if (Date.now() < nextRecovery) return;
  nextRecovery = Date.now() + RECOVERY_EVERY_MS;

  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("search_index_needs_work", {
    p_model: SEARCH_EMBEDDING_MODEL,
  });
  if (error) {
    log("warn", "No se pudo revisar el índice de búsqueda", { error: error.message });
    return;
  }
  if (data !== true) return;

  const { error: enqueueError } = await supabase.rpc("search_index_enqueue_backfill");
  if (enqueueError) {
    log("warn", "No se pudo reencolar la carga del índice", { error: enqueueError.message });
  }
}

export function resetSearchIndexRecoveryForTests(): void {
  nextRecovery = 0;
}
