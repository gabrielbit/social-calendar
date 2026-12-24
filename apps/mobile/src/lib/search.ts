import { config } from "./config";
import { deviceZone } from "./dates";
import { demoSocial } from "./demo";
import { getSupabase } from "./supabase";
import { usingDemo } from "./queries";
import { buildSearchPath, type SearchWhen } from "./search-path";

export { buildSearchPath };
export type { SearchWhen };

export type SearchEventHit = {
  occurrenceId: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  coverImageUrl: string | null;
  authorSlug: string;
  authorName: string;
  zone: string | null;
  tagSlugs: string[];
  venueName: string | null;
  venueSlug: string | null;
  relevance: number;
  memoryKind: "going" | "saved" | "reposted" | null;
  memoryLabel: "Marcaste Voy" | "Lo guardaste" | "Lo reposteaste" | null;
};

export type SearchEventsResponse = {
  results: SearchEventHit[];
  when: SearchWhen;
  from: string;
  to: string;
  timezone: string;
  query: string;
  personalized: boolean;
  textOnly: boolean;
};

export async function searchEventHits(params: {
  q?: string;
  when?: SearchWhen;
}): Promise<SearchEventsResponse> {
  if (usingDemo) {
    const needle = (params.q ?? "").trim().toLowerCase();
    const now = Date.now();
    const events = demoSocial().events.filter((event) => {
      const matches = !needle || event.title.toLowerCase().includes(needle);
      const past = Date.parse(event.ends_at) <= now;
      return matches && (params.when === "past" ? past : !past);
    });
    return {
      results: events.map((event) => ({
        occurrenceId: event.occurrence_id,
        eventId: event.event_id,
        title: event.title,
        startsAt: event.starts_at,
        endsAt: event.ends_at,
        allDay: event.all_day,
        timezone: event.timezone,
        coverImageUrl: event.cover_image_url,
        authorSlug: event.author_slug,
        authorName: event.author_name,
        zone: event.zone,
        tagSlugs: [],
        venueName: event.venue_name ?? null,
        venueSlug: null,
        relevance: 1,
        memoryKind: event.going ? "going" : event.saved ? "saved" : null,
        memoryLabel: event.going ? "Marcaste Voy" : event.saved ? "Lo guardaste" : null,
      })),
      when: params.when ?? "upcoming",
      from: new Date().toISOString(),
      to: new Date().toISOString(),
      timezone: deviceZone(),
      query: params.q ?? "",
      personalized: true,
      textOnly: true,
    };
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  const {
    data: { session },
  } = await getSupabase().auth.getSession();
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

  const response = await fetch(`${config.apiUrl}/api${buildSearchPath(params)}`, { headers });
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = { error: text };
    }
  }
  if (!response.ok) {
    const message =
      typeof parsed === "object" && parsed && "error" in parsed
        ? String((parsed as { error: string }).error)
        : "No se pudo buscar.";
    throw new Error(response.status === 429 ? "Hay demasiadas búsquedas seguidas. Esperá un momento." : message);
  }
  return parsed as SearchEventsResponse;
}
