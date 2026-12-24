import { env } from "../config.js";
import { createServiceClient, createUserClient } from "../lib/supabase.js";
import { embedSearchQuery } from "./search-embeddings.js";
import { interpretSearchQuery, type SearchWhen } from "./search-dates.js";

export type SearchEventsInput = {
  query?: string;
  when?: SearchWhen;
  from?: string;
  to?: string;
  timezone?: string;
  zone?: string;
  tag?: string;
  limit?: number;
  jwt?: string;
  now?: Date;
};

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

const SEARCH_RATE = new Map<string, { startedAt: number; count: number }>();
const SEARCH_RATE_WINDOW_MS = 60_000;
const SEARCH_RATE_MAX = 30;

export function checkSearchRateLimit(key: string): boolean {
  const now = Date.now();
  const previous = SEARCH_RATE.get(key);
  const bucket =
    !previous || now - previous.startedAt >= SEARCH_RATE_WINDOW_MS
      ? { startedAt: now, count: 0 }
      : previous;
  bucket.count += 1;
  SEARCH_RATE.set(key, bucket);
  if (SEARCH_RATE.size > 10_000) {
    for (const [candidate, value] of SEARCH_RATE) {
      if (now - value.startedAt >= SEARCH_RATE_WINDOW_MS) SEARCH_RATE.delete(candidate);
    }
  }
  return bucket.count <= SEARCH_RATE_MAX;
}

export function resetSearchRateLimit(): void {
  SEARCH_RATE.clear();
}

function asString(value: unknown): string {
  return value == null ? "" : String(value);
}

function asNullable(value: unknown): string | null {
  return value == null || value === "" ? null : String(value);
}

function mapHit(row: Record<string, unknown>): SearchEventHit {
  const memoryKind = row.memory_kind;
  const memoryLabel = row.memory_label;
  return {
    occurrenceId: asString(row.occurrence_id),
    eventId: asString(row.event_id),
    title: asString(row.title),
    startsAt: asString(row.starts_at),
    endsAt: asString(row.ends_at),
    allDay: Boolean(row.all_day),
    timezone: asString(row.timezone),
    coverImageUrl: asNullable(row.cover_image_url),
    authorSlug: asString(row.author_slug),
    authorName: asString(row.author_name),
    zone: asNullable(row.zone),
    tagSlugs: Array.isArray(row.tag_slugs) ? row.tag_slugs.map((slug) => String(slug)) : [],
    venueName: asNullable(row.venue_name),
    venueSlug: asNullable(row.venue_slug),
    relevance: Number(row.relevance ?? 0),
    memoryKind:
      memoryKind === "going" || memoryKind === "saved" || memoryKind === "reposted" ? memoryKind : null,
    memoryLabel:
      memoryLabel === "Marcaste Voy" || memoryLabel === "Lo guardaste" || memoryLabel === "Lo reposteaste"
        ? memoryLabel
        : null,
  };
}

export async function searchEvents(input: SearchEventsInput): Promise<{
  results: SearchEventHit[];
  when: SearchWhen;
  from: string;
  to: string;
  timezone: string;
  query: string;
  personalized: boolean;
  textOnly: boolean;
}> {
  const window = interpretSearchQuery({
    query: input.query,
    when: input.when,
    from: input.from,
    to: input.to,
    timezone: input.timezone,
    now: input.now,
  });

  const embedding = await embedSearchQuery(window.leftoverQuery);
  const db = createUserClient(input.jwt || env.SUPABASE_ANON_KEY);
  const { data, error } = await db.rpc("search_events", {
    p_query: window.leftoverQuery,
    p_embedding: embedding?.embedding ?? null,
    p_from: window.from.toISOString(),
    p_to: window.to.toISOString(),
    p_zone: input.zone?.trim() ?? "",
    p_tag: input.tag?.trim() ?? "",
    p_limit: input.limit ?? 40,
    p_past: window.when === "past",
  });

  if (error) throw new Error(error.message);

  return {
    results: (data ?? []).map((row: Record<string, unknown>) => mapHit(row)),
    when: window.when,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    timezone: window.timezone,
    query: window.leftoverQuery,
    personalized: Boolean(input.jwt),
    textOnly: Boolean(window.leftoverQuery) && !embedding,
  };
}

export async function resolveSearchSession(
  authorization?: string,
): Promise<{ jwt: string; userId: string } | undefined> {
  if (!authorization?.startsWith("Bearer ")) return undefined;
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) return undefined;
  const { data } = await createServiceClient().auth.getUser(token);
  return data.user ? { jwt: token, userId: data.user.id } : undefined;
}
