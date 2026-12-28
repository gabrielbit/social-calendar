import { createServiceClient } from "../lib/supabase.js";
import { httpError, requireAgentEnabled } from "./access.js";
import type { AgentCard, DeleteCard } from "./tools.js";

export type AgentMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  imageUrls: string[];
  cards: AgentCard[];
  createdAt: string;
};

const HISTORY = 20;

export function mapMessage(row: Record<string, unknown>): AgentMessage {
  return {
    id: String(row.id),
    role: row.role === "assistant" ? "assistant" : "user",
    content: String(row.content ?? ""),
    imageUrls: Array.isArray(row.image_urls) ? (row.image_urls as string[]) : [],
    cards: Array.isArray(row.actions) ? (row.actions as AgentCard[]) : [],
    createdAt: String(row.created_at),
  };
}

/** Los más nuevos, devueltos en orden de lectura. */
export async function recentMessages(threadId: string, limit = HISTORY) {
  const { data, error } = await createServiceClient()
    .from("agent_messages")
    .select("id, role, content, image_urls, actions, tool_log, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<Record<string, unknown>>).reverse();
}

/** El estado de un borrado cambia después de guardar el mensaje: se lee de la acción. */
async function withDeleteStatus(messages: AgentMessage[]): Promise<AgentMessage[]> {
  const ids = messages.flatMap((message) =>
    message.cards.filter((card): card is DeleteCard => card.kind === "delete").map((card) => card.actionId),
  );
  if (!ids.length) return messages;
  const { data, error } = await createServiceClient()
    .from("agent_pending_actions")
    .select("id, status, outcome, expires_at")
    .in("id", ids);
  if (error) throw new Error(error.message);
  const byId = new Map((data ?? []).map((row) => [String(row.id), row]));
  return messages.map((message) => ({
    ...message,
    cards: message.cards.map((card) => {
      if (card.kind !== "delete") return card;
      const row = byId.get(card.actionId);
      const expired = !row || (row.status === "pending" && Date.parse(String(row.expires_at)) <= Date.now());
      return {
        ...card,
        status: expired ? "expired" : (row.status as DeleteCard["status"]),
        outcome: (row?.outcome as DeleteCard["outcome"] | null) ?? card.outcome,
      };
    }),
  }));
}

export async function latestThread(userId: string): Promise<{ id: string; messages: AgentMessage[] } | null> {
  await requireAgentEnabled(userId);
  const { data, error } = await createServiceClient()
    .from("agent_threads")
    .select("id")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const messages = (await recentMessages(String(data.id), 60)).map(mapMessage);
  return { id: String(data.id), messages: await withDeleteStatus(messages) };
}

export async function ensureThread(userId: string, threadId?: string): Promise<string> {
  const db = createServiceClient();
  if (threadId) {
    const { data, error } = await db
      .from("agent_threads")
      .select("id")
      .eq("id", threadId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw httpError(404, "No encontramos esa conversación");
    return String(data.id);
  }
  const { data, error } = await db.from("agent_threads").insert({ user_id: userId }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo abrir la conversación");
  return String(data.id);
}

export async function saveMessage(input: {
  threadId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  imageUrls?: string[];
  cards?: AgentCard[];
  toolLog?: string | null;
}): Promise<AgentMessage> {
  const db = createServiceClient();
  const { data, error } = await db
    .from("agent_messages")
    .insert({
      thread_id: input.threadId,
      user_id: input.userId,
      role: input.role,
      content: input.content,
      image_urls: input.imageUrls ?? [],
      actions: input.cards ?? [],
      tool_log: input.toolLog ?? null,
    })
    .select("id, role, content, image_urls, actions, created_at")
    .single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo guardar el mensaje");
  const { error: touchError } = await db
    .from("agent_threads")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", input.threadId);
  if (touchError) console.error("[agent] no se pudo actualizar la conversación:", touchError.message);
  return mapMessage(data as Record<string, unknown>);
}

export async function removeMessage(id: string) {
  const { error } = await createServiceClient().from("agent_messages").delete().eq("id", id);
  if (error) console.error("[agent] no se pudo quitar el mensaje:", error.message);
}
