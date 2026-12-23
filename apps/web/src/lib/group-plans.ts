import type { SupabaseClient } from "@supabase/supabase-js";

export type GroupPlanScope = "occurrence" | "series";

type RpcError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
} | null;

/** PostgREST todavía expone la función anterior, sin alcance de serie. */
export function missingGroupScope(error: RpcError) {
  if (!error || error.code !== "PGRST202") return false;
  const text = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`;
  return /edit_group_plans/i.test(text) && /p_scope/i.test(text);
}

async function seriesOccurrenceIds(client: SupabaseClient, occurrenceId: string) {
  const current = await client
    .from("event_occurrences")
    .select("event_id")
    .eq("id", occurrenceId)
    .maybeSingle();
  if (current.error) throw current.error;
  if (!current.data?.event_id) throw new Error("group_plan_unavailable");

  const rows = await client
    .from("event_occurrences")
    .select("id")
    .eq("event_id", current.data.event_id)
    .eq("cancelled", false)
    .gt("ends_at", new Date().toISOString());
  if (rows.error) throw rows.error;
  const ids = (rows.data ?? []).map((row) => row.id as string);
  return ids.length ? ids : [occurrenceId];
}

export async function editGroupPlans(
  client: SupabaseClient,
  opts: {
    occurrenceId: string;
    add: string[];
    remove: string[];
    scope: GroupPlanScope;
  },
) {
  const scoped = await client.rpc("edit_group_plans", {
    p_occurrence_id: opts.occurrenceId,
    p_add: opts.add,
    p_remove: opts.remove,
    p_scope: opts.scope,
  });
  if (!scoped.error) return { fallback: false };
  if (!missingGroupScope(scoped.error)) throw scoped.error;

  const ids = opts.scope === "series"
    ? await seriesOccurrenceIds(client, opts.occurrenceId)
    : [opts.occurrenceId];

  for (const occurrenceId of ids) {
    const legacy = await client.rpc("edit_group_plans", {
      p_occurrence_id: occurrenceId,
      p_add: opts.add,
      p_remove: opts.remove,
    });
    if (legacy.error) throw legacy.error;
  }
  return { fallback: true };
}
