import { createServiceClient } from "../lib/supabase.js";
import { monthUsage } from "./usage.js";

const MICRO = 1_000_000;

export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export async function requireAgentEnabled(userId: string): Promise<{ limit: number }> {
  const { data, error } = await createServiceClient()
    .from("agent_entitlements")
    .select("enabled, monthly_limit_micro_usd")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.enabled) throw httpError(403, "No tenés habilitado el asistente");
  return { limit: Number(data.monthly_limit_micro_usd) };
}

/** Lo que queda del mes en microdólares. Corta antes de gastar. */
export async function requireAgentBudget(userId: string): Promise<number> {
  const { limit } = await requireAgentEnabled(userId);
  const used = (await monthUsage([userId])).get(userId)?.cost ?? 0;
  if (used >= limit) {
    throw httpError(402, "Llegaste al tope de uso del asistente de este mes. Se renueva el día 1.");
  }
  return limit - used;
}

export async function listAgentUsers() {
  const db = createServiceClient();
  const { data, error } = await db
    .from("agent_entitlements")
    .select("user_id, monthly_limit_micro_usd, profile:profiles!agent_entitlements_user_id_fkey(slug, display_name)")
    .eq("enabled", true)
    .order("created_at");
  if (error) throw new Error(error.message);
  const usage = await monthUsage((data ?? []).map((row) => String(row.user_id)));
  return (data ?? []).map((row) => {
    const profile = (Array.isArray(row.profile) ? row.profile[0] : row.profile) as
      | { slug?: string; display_name?: string }
      | null;
    const spent = usage.get(String(row.user_id));
    return {
      userId: String(row.user_id),
      slug: profile?.slug ?? null,
      displayName: profile?.display_name ?? null,
      monthlyLimitUsd: Number(row.monthly_limit_micro_usd) / MICRO,
      usedUsd: (spent?.cost ?? 0) / MICRO,
    };
  });
}

export async function enableAgentBySlug(slug: string, addedBy: string) {
  const db = createServiceClient();
  const { data: profile, error } = await db
    .from("profiles")
    .select("id")
    .eq("slug", slug.trim().toLowerCase().replace(/^@/, ""))
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile) throw httpError(404, "No hay un perfil con ese usuario");
  const { error: saveError } = await db.from("agent_entitlements").upsert({
    user_id: profile.id,
    enabled: true,
    enabled_at: new Date().toISOString(),
    added_by: addedBy,
  });
  if (saveError) throw new Error(saveError.message);
  return listAgentUsers();
}

export async function setAgentLimit(userId: string, monthlyLimitUsd: number) {
  const { error } = await createServiceClient()
    .from("agent_entitlements")
    .update({ monthly_limit_micro_usd: Math.round(monthlyLimitUsd * MICRO) })
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return listAgentUsers();
}

/** Apaga el acceso y conserva el tope y el consumo, por si vuelve. */
export async function disableAgent(userId: string) {
  const { error } = await createServiceClient()
    .from("agent_entitlements")
    .update({ enabled: false })
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return listAgentUsers();
}
