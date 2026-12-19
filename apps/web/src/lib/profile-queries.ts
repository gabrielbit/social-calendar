import "server-only";
import { cache } from "react";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { ProfilePublic } from "@/lib/types";

// Nunca usar cookies en el sitemap ni en las descargas del perfil: ni el
// propietario debe exportar por accidente sus borradores o fichas privadas.
export function anonymousReader() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

type VisibleProfile = Pick<ProfilePublic,
  "id" | "slug" | "display_name" | "profile_type" | "bio" | "avatar_url" | "public_location"
  | "instagram_handle" | "whatsapp_phone" | "contact_email" | "allow_contact"
> & { is_private: boolean };

export const readProfile = cache(async (slug: string) => {
  const db = await createClient();
  const { data, error } = await db.from("profiles_public").select(`
    id,slug,display_name,profile_type,bio,avatar_url,public_location,is_private,
    instagram_handle,whatsapp_phone,contact_email,allow_contact
  `).eq("slug", slug).maybeSingle();
  if (error) throw error;
  return data as VisibleProfile | null;
});

export async function publicExport(profileId: string) {
  const db = anonymousReader();
  const now = new Date();
  const until = new Date(now);
  until.setMonth(until.getMonth() + 6);
  const { data } = await db.from("social_dates")
    .select("occurrence_id,title,starts_at,ends_at,all_day,timezone")
    .or(`author_id.eq.${profileId},reposted_by.cs.{${profileId}}`)
    .gt("ends_at",now.toISOString()).lt("starts_at",until.toISOString()).order("starts_at");
  return (data ?? []).map((o) => ({
    occurrenceId: o.occurrence_id,
    title: o.title,
    startsAt: o.starts_at,
    endsAt: o.ends_at,
    allDay: o.all_day,
    timezone: o.timezone,
  }));
}

export async function relationships(userId: string | undefined, ids: string[]) {
  const following = new Set<string>();
  const pending = new Set<string>();
  if (!userId || !ids.length) return { following, pending };
  const db = await createClient();
  const [accepted, requests] = await Promise.all([
    db.from("follows").select("following_id").eq("follower_id", userId).in("following_id", ids),
    db.from("follow_requests").select("following_id").eq("follower_id", userId).in("following_id", ids),
  ]);
  if (accepted.error || requests.error) throw accepted.error ?? requests.error;
  for (const row of accepted.data) following.add(row.following_id);
  for (const row of requests.data) pending.add(row.following_id);
  return { following, pending };
}
