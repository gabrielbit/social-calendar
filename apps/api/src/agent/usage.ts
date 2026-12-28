import { createServiceClient } from "../lib/supabase.js";

/** Microdólares por token de Claude Sonnet 5.6: US$2 entrada, US$10 salida, por millón. */
const INPUT = 2;
const OUTPUT = 10;
const CACHE_WRITE = 2.5;
const CACHE_READ = 0.1;

type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  iterations?: unknown;
};

export type TokenUsage = { input: number; output: number; cacheWrite: number; cacheRead: number };

export function readUsage(usage: UsageLike): TokenUsage {
  // Si otro modelo tomó el pedido, cada intento se factura y viene en iterations.
  const parts = Array.isArray(usage.iterations) && usage.iterations.length
    ? (usage.iterations as UsageLike[])
    : [usage];
  return parts.reduce<TokenUsage>(
    (sum, part) => ({
      input: sum.input + (part.input_tokens ?? 0),
      output: sum.output + (part.output_tokens ?? 0),
      cacheWrite: sum.cacheWrite + (part.cache_creation_input_tokens ?? 0),
      cacheRead: sum.cacheRead + (part.cache_read_input_tokens ?? 0),
    }),
    { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
  );
}

export function costMicroUsd(usage: TokenUsage): number {
  return Math.ceil(
    usage.input * INPUT + usage.output * OUTPUT + usage.cacheWrite * CACHE_WRITE + usage.cacheRead * CACHE_READ,
  );
}

export async function recordUsage(input: {
  userId: string;
  threadId: string;
  model: string;
  usage: UsageLike;
}): Promise<number> {
  const tokens = readUsage(input.usage);
  const cost = costMicroUsd(tokens);
  const { error } = await createServiceClient().from("agent_usage").insert({
    user_id: input.userId,
    thread_id: input.threadId,
    model: input.model,
    input_tokens: tokens.input,
    output_tokens: tokens.output,
    cache_write_tokens: tokens.cacheWrite,
    cache_read_tokens: tokens.cacheRead,
    cost_micro_usd: cost,
  });
  if (error) console.error("[agent] no se pudo registrar el consumo:", error.message);
  return cost;
}

export async function monthUsage(userIds: string[]): Promise<Map<string, { cost: number; calls: number }>> {
  if (!userIds.length) return new Map();
  const { data, error } = await createServiceClient().rpc("agent_month_usage", { p_user_ids: userIds });
  if (error) throw new Error(error.message);
  return new Map(
    ((data ?? []) as Array<{ user_id: string; cost_micro_usd: number; calls: number }>).map((row) => [
      row.user_id,
      { cost: Number(row.cost_micro_usd), calls: Number(row.calls) },
    ]),
  );
}
