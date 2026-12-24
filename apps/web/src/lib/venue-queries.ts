import "server-only";
import { cache } from "react";
import { missingVenueSchema } from "@/lib/schema-compat";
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
  google_place_id: string | null;
  venue_type: string | null;
  instagram_handle: string | null;
  whatsapp_phone: string | null;
  contact_email: string | null;
  verified_at: string | null;
  /** Falso cuando la web salió antes que la migración de perfiles. */
  profile_ready: boolean;
};

const BASE_COLUMNS =
  "id, slug, name, address, city, zone, avatar_url, cover_url, bio, website_url, owner_id, created_by, google_place_id";
const PROFILE_COLUMNS = "venue_type, instagram_handle, whatsapp_phone, contact_email, verified_at";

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
  const read = (columns: string) =>
    supabase.from("venues").select(columns).eq("kind", "place").eq("slug", slug).maybeSingle();
  let { data, error } = await read(`${BASE_COLUMNS}, ${PROFILE_COLUMNS}`);
  const ready = !missingVenueSchema(error);
  if (!ready) ({ data, error } = await read(BASE_COLUMNS));
  const row = data as unknown as Partial<VenueProfileRecord> | null;
  if (error || !row?.slug) return null;
  return {
    venue_type: null,
    instagram_handle: null,
    whatsapp_phone: null,
    contact_email: null,
    verified_at: null,
    ...row,
    profile_ready: ready,
  } as VenueProfileRecord;
});

export function isVenueVerified(venue: Pick<VenueProfileRecord, "owner_id" | "verified_at">) {
  return Boolean(venue.verified_at && venue.owner_id);
}

export function isVenueOwner(
  venue: Pick<VenueProfileRecord, "owner_id" | "created_by" | "verified_at">,
  userId: string | null | undefined,
) {
  if (!userId) return false;
  if (venue.owner_id) return venue.owner_id === userId;
  return !venue.verified_at && venue.created_by === userId;
}

export async function readIsAdmin(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  return !error && Boolean(data);
}

export type OwnVenue = {
  id: string;
  slug: string;
  name: string;
  avatar_url: string | null;
  address: string | null;
  zone: string | null;
};

export async function readOwnVenues(userId: string): Promise<OwnVenue[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("venues")
    .select("id, slug, name, avatar_url, address, zone")
    .eq("kind", "place")
    .not("slug", "is", null)
    .or(`owner_id.eq.${userId},and(owner_id.is.null,created_by.eq.${userId})`)
    .order("name")
    .limit(50);
  return error ? [] : ((data ?? []) as OwnVenue[]);
}

export async function readVenueFollowState(venueId: string, userId: string | null | undefined) {
  const supabase = await createClient();
  const [total, mine] = await Promise.all([
    supabase.rpc("venue_followers_count", { p_venue_id: venueId }),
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
    followersCount: Number(total.data ?? 0),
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
