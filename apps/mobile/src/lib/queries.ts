import { demoDetail, demoProfile, demoSocial } from "./demo";
import { getSupabase } from "./supabase";
import type { Audience, OccurrenceDetail, PersonalState, PlanChange, ProfilePublic, SocialData, SocialDate } from "./types";

export let usingDemo = false;

export function setDemoMode(value: boolean) {
  usingDemo = value;
}

function requireData<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  if (result.data === null) throw new Error("No pudimos recuperar tus planes.");
  return result.data;
}

export async function loadAudience(): Promise<Audience> {
  if (usingDemo) return demoSocial().audience;
  const db = getSupabase();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) {
    return { id: null, name: "", slug: "", private: false, groups: [], follows: [], pending: [] };
  }
  const [profile, groups, follows, pending] = await Promise.all([
    db.from("profiles_public").select("display_name,slug,is_private").eq("id", user.id).maybeSingle(),
    db.from("plan_groups").select("id,name,owner_id").order("name"),
    db.from("follows").select("following_id").eq("follower_id", user.id),
    db.from("follow_requests").select("following_id").eq("follower_id", user.id),
  ]);
  if (profile.error) throw new Error(profile.error.message);
  return {
    id: user.id,
    name: profile.data?.display_name ?? "",
    slug: profile.data?.slug ?? "",
    private: profile.data?.is_private ?? true,
    groups: requireData(groups),
    follows: requireData(follows).map((row) => row.following_id),
    pending: requireData(pending).map((row) => row.following_id),
  };
}

export async function loadSocial(opts: { profileId?: string; occurrenceId?: string; includePast?: boolean } = {}): Promise<SocialData> {
  if (usingDemo) {
    const data = demoSocial();
    const events = opts.profileId
      ? data.events.filter((event) => event.author_id === opts.profileId || event.reposts.some((post) => post.id === opts.profileId))
      : opts.occurrenceId
        ? data.events.filter((event) => event.occurrence_id === opts.occurrenceId)
        : data.events;
    return { audience: data.audience, events };
  }
  const db = getSupabase();
  const audience = await loadAudience();
  const following = new Set(audience.follows);
  const events: SocialDate[] = [];
  const now = new Date();
  const from = new Date(now);
  from.setMonth(from.getMonth() - 12);
  const pageSize = 300;
  for (let offset = 0; ; offset += pageSize) {
    let query = db.from("social_dates").select("*");
    if (!opts.occurrenceId) query = query.gt("ends_at", (opts.includePast ? from : now).toISOString());
    if (opts.occurrenceId) query = query.eq("occurrence_id", opts.occurrenceId);
    if (opts.profileId) {
      if (!/^[a-f0-9-]{36}$/i.test(opts.profileId)) throw new Error("Perfil inválido");
      query = query.or(`author_id.eq.${opts.profileId},reposted_by.cs.{${opts.profileId}}`);
    }
    const rows = requireData(await query.order("starts_at").order("occurrence_id").range(offset, offset + pageSize - 1)) as SocialDate[];
    const personal = new Map<string, PersonalState>();
    if (audience.id && rows.length) {
      const contexts = requireData(await db.rpc("my_plan_context", { ids: rows.map((row) => row.occurrence_id) })) as (PersonalState & {
        occurrence_id: string;
      })[];
      for (const state of contexts) personal.set(state.occurrence_id, state);
    }
    for (const row of rows) {
      const follows = following.has(row.author_id) || (row.reposts ?? []).some((post) => following.has(post.id));
      const mine = row.author_id === audience.id || (row.reposts ?? []).some((post) => post.id === audience.id);
      events.push({
        ...row,
        reposts: row.reposts ?? [],
        saved: false,
        going: false,
        overlap: false,
        contributions: [],
        ...personal.get(row.occurrence_id),
        following: follows,
        suggested: !mine && !follows,
        own: mine,
      });
    }
    if (rows.length < pageSize) break;
  }
  return { audience, events };
}

export async function loadChanges(): Promise<PlanChange[]> {
  if (usingDemo) return [];
  const audience = await loadAudience();
  if (!audience.id) return [];
  const db = getSupabase();
  return requireData(await db.rpc("plan_changes")) as PlanChange[];
}

export async function loadProfile(slug: string): Promise<ProfilePublic | null> {
  if (usingDemo) return demoProfile(slug);
  const db = getSupabase();
  const { data, error } = await db
    .from("profiles_public")
    .select(
      "id,slug,display_name,profile_type,bio,avatar_url,public_location,instagram_handle,whatsapp_phone,contact_email,allow_contact,is_private",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as ProfilePublic | null;
}

export async function loadDetail(occurrenceId: string): Promise<OccurrenceDetail | null> {
  if (usingDemo) return demoDetail(occurrenceId);
  const db = getSupabase();
  const { data, error } = await db
    .from("event_occurrences")
    .select(
      `id, event_id, starts_at, ends_at, all_day, timezone, cancelled,
      event:events (
        id, title, description_html, visibility, location_mode, online_url, site_url,
        cover_image_url, author_id, timezone, rrule,
        author:profiles!events_author_id_fkey ( slug, display_name ),
        venue:venues ( name, address, zone, city )
      )`,
    )
    .eq("id", occurrenceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.event) return null;
  const raw = data as Record<string, unknown>;
  const nested = Array.isArray(raw.event) ? raw.event[0] : raw.event;
  const eventRaw = nested as Record<string, unknown>;
  const authorRaw = eventRaw.author;
  const venueRaw = eventRaw.venue;
  const social = await loadSocial({ occurrenceId });
  return {
    id: String(raw.id),
    event_id: String(raw.event_id),
    starts_at: String(raw.starts_at),
    ends_at: String(raw.ends_at),
    all_day: Boolean(raw.all_day),
    timezone: String(raw.timezone),
    cancelled: Boolean(raw.cancelled),
    social: social.events[0] ?? null,
    audience: social.audience,
    event: {
      id: String(eventRaw.id),
      title: String(eventRaw.title),
      description_html: (eventRaw.description_html as string | null) ?? null,
      visibility: eventRaw.visibility as OccurrenceDetail["event"]["visibility"],
      location_mode: eventRaw.location_mode as OccurrenceDetail["event"]["location_mode"],
      online_url: (eventRaw.online_url as string | null) ?? null,
      site_url: (eventRaw.site_url as string | null) ?? null,
      cover_image_url: (eventRaw.cover_image_url as string | null) ?? null,
      author_id: String(eventRaw.author_id),
      rrule: eventRaw.rrule ? String(eventRaw.rrule) : null,
      timezone: String(eventRaw.timezone),
      author: (Array.isArray(authorRaw) ? authorRaw[0] : authorRaw) as OccurrenceDetail["event"]["author"],
      venue: (Array.isArray(venueRaw) ? venueRaw[0] : venueRaw) as OccurrenceDetail["event"]["venue"],
    },
  };
}

export async function searchPeople(query: string) {
  if (usingDemo) {
    return [demoProfile("ana"), demoProfile("nico")].filter(
      (profile) => profile && `${profile.display_name} ${profile.slug}`.toLowerCase().includes(query.toLowerCase()),
    ) as ProfilePublic[];
  }
  const db = getSupabase();
  const { data, error } = await db.rpc("search_people", { p_query: query });
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; slug: string; display_name: string; is_private: boolean }[];
}

export async function searchPlans(query: string, when: "upcoming" | "past" = "upcoming") {
  if (usingDemo) {
    const now = Date.now();
    return demoSocial().events.filter((event) => {
      const matches = event.title.toLowerCase().includes(query.toLowerCase());
      const past = Date.parse(event.ends_at) <= now;
      return matches && (when === "past" ? past : !past);
    });
  }
  const db = getSupabase();
  const now = Date.now();
  const past = when === "past";
  const { data, error } = await db.rpc("search_plans", {
    p_query: query,
    p_from: past ? new Date(now - 730 * 86400000).toISOString() : new Date(now).toISOString(),
    p_to: query ? "infinity" : past ? new Date(now).toISOString() : new Date(now + 90 * 86400000).toISOString(),
    p_tag: "",
    p_zone: "",
  });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { occurrence_id: string; title: string; starts_at: string; timezone: string; all_day: boolean; author_slug: string; author_name: string; venue_name?: string | null }[];
  return past ? [...rows].reverse() : rows;
}

export async function searchPlaces(query: string) {
  if (usingDemo) return [];
  const db = getSupabase();
  const { data, error } = await db.rpc("search_places", { p_query: query, p_zone: "" });
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; slug: string; name: string; zone: string | null; address: string | null }[];
}
