import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { apiFetch, ApiError } from "@/lib/api";
import type { ExploreResult } from "@/lib/types";

export type SearchWhen = "upcoming" | "past";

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

export type EventSearchParams = {
  q?: string;
  when?: SearchWhen;
  from?: string;
  to?: string;
  timezone?: string;
  zone?: string;
  tag?: string;
};

export function parseSearchWhen(value: string | undefined): SearchWhen | undefined {
  return value === "upcoming" || value === "past" ? value : undefined;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function resolveSearchTimeZone(value: string | undefined): string {
  const trimmed = value?.trim();
  if (trimmed && isValidTimeZone(trimmed)) return trimmed;
  return DEFAULT_TIMEZONE;
}

export function buildSearchPath(params: EventSearchParams): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) search.set("q", q);
  if (params.when) search.set("when", params.when);
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.timezone) search.set("timezone", params.timezone);
  if (params.zone) search.set("zone", params.zone);
  if (params.tag) search.set("tag", params.tag);
  const query = search.toString();
  return query ? `/search?${query}` : "/search";
}

export function hitToExploreResult(hit: SearchEventHit): ExploreResult {
  return {
    occurrence_id: hit.occurrenceId,
    title: hit.title,
    starts_at: hit.startsAt,
    ends_at: hit.endsAt,
    all_day: hit.allDay,
    timezone: hit.timezone,
    cover_image_url: hit.coverImageUrl,
    author_slug: hit.authorSlug,
    author_name: hit.authorName,
    zone: hit.zone,
    tag_slugs: hit.tagSlugs,
    venue_name: hit.venueName,
    venue_slug: hit.venueSlug,
    memory_label: hit.memoryLabel,
  };
}

export async function searchEventHits(params: EventSearchParams): Promise<SearchEventsResponse> {
  return apiFetch<SearchEventsResponse>(buildSearchPath(params), { cache: "no-store" });
}

export function searchErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    return "Hay demasiadas búsquedas seguidas. Esperá un momento e intentá de nuevo.";
  }
  return "No se pudieron consultar los planes. Revisá los filtros e intentá de nuevo.";
}
