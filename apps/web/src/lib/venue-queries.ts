import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type VenueProfileRecord = {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  bio: string | null;
  website_url: string | null;
  owner_id: string | null;
  created_by: string | null;
};

export type VenueProfileEvent = {
  occurrence_id: string;
  event_id: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  title: string;
  cover_image_url: string | null;
  visibility: string;
  author_id: string;
  author_slug: string;
  author_name: string;
};

export const readVenueBySlug = cache(async (slug: string): Promise<VenueProfileRecord | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("venues")
    .select("id, slug, name, address, city, zone, avatar_url, cover_url, bio, website_url, owner_id, created_by")
    .eq("kind", "place")
    .eq("slug", slug)
    .maybeSingle();
  if (error || !data || !data.slug) return null;
  return data as VenueProfileRecord;
});

export async function readVenueFollowState(venueId: string, userId: string | null | undefined) {
  const supabase = await createClient();
  const [{ count }, mine] = await Promise.all([
    supabase
      .from("venue_follows")
      .select("follower_id", { head: true, count: "exact" })
      .eq("venue_id", venueId),
    userId
      ? supabase
          .from("venue_follows")
          .select("follower_id")
          .eq("venue_id", venueId)
          .eq("follower_id", userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  return {
    followersCount: count ?? 0,
    isFollowing: Boolean(mine.data),
  };
}

export async function readVenueOccurrences(
  venueId: string,
  venueAvatarUrl: string | null,
  from: string,
  to: string,
): Promise<VenueProfileEvent[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("venue_occurrences", {
    p_venue_id: venueId,
    p_from: from,
    p_to: to,
  });
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((row) => ({
    occurrence_id: String(row.occurrence_id),
    event_id: String(row.event_id),
    starts_at: String(row.starts_at),
    ends_at: String(row.ends_at),
    all_day: Boolean(row.all_day),
    timezone: String(row.timezone),
    title: String(row.title),
    cover_image_url: (row.cover_image_url ? String(row.cover_image_url) : null) ?? venueAvatarUrl,
    visibility: String(row.visibility),
    author_id: String(row.author_id),
    author_slug: String(row.author_slug),
    author_name: String(row.author_name),
  }));
}
