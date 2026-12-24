import {
  DEFAULT_TIMEZONE,
  matchCatalogEvent,
  type CatalogCandidate,
  type CatalogExistingEvent,
  type CreateEventInput,
} from "@agenda/domain";
import { createServiceClient } from "../lib/supabase.js";

const MATCH_WINDOW_MS = 3 * 60 * 60 * 1000;
const MAX_MATCHES = 5;

export type RepostMatchCard = {
  occurrenceId: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  place: string | null;
  authorName: string;
  authorSlug: string | null;
  reasons: string[];
};

export type RepostMatchQuery = Pick<
  CreateEventInput,
  | "title"
  | "descriptionHtml"
  | "startsAt"
  | "endsAt"
  | "allDay"
  | "timezone"
  | "venueId"
  | "locationLabel"
  | "onlineUrl"
  | "siteUrl"
  | "ticketsUrl"
  | "locationMode"
  | "linkedBirthday"
  | "editorialStatus"
>;

export class RepostMatchRequiredError extends Error {
  statusCode = 409;
  code = "repost_matches" as const;
  matches: RepostMatchCard[];

  constructor(matches: RepostMatchCard[]) {
    super("Hay un plan vigente que se puede difundir. Confirmá si es el mismo o si es otro evento.");
    this.name = "RepostMatchRequiredError";
    this.matches = matches;
  }
}

function nestedRecord(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (Array.isArray(value)) return nestedRecord(value[0]);
  if (typeof value === "object") return value as Record<string, unknown>;
  return null;
}

function placeLabel(online: boolean, name?: string, address?: string): string | null {
  if (online) return "Online";
  const venueName = name?.trim() || "";
  const venueAddress = address?.trim() || "";
  if (venueName && venueAddress && venueAddress !== venueName && !venueAddress.startsWith(`${venueName} ·`)) {
    return `${venueName} · ${venueAddress}`;
  }
  return venueName || venueAddress || null;
}

function matchWindow(startsAt: string, allDay: boolean): { from: string; to: string } {
  const start = Date.parse(startsAt);
  const pad = allDay ? 36 * 60 * 60 * 1000 : MATCH_WINDOW_MS;
  return {
    from: new Date(start - pad).toISOString(),
    to: new Date(start + pad).toISOString(),
  };
}

async function venueNameFor(venueId: string | null | undefined, locationLabel: string | null | undefined) {
  if (venueId) {
    const { data } = await createServiceClient().from("venues").select("name").eq("id", venueId).maybeSingle();
    if (data?.name) return { venueId, venueName: String(data.name) };
  }
  const label = locationLabel?.trim() || null;
  return { venueId: venueId ?? null, venueName: label };
}

async function blockedAuthorIds(userId: string): Promise<Set<string>> {
  const { data, error } = await createServiceClient()
    .from("author_aggregation_blocks")
    .select("author_id")
    .eq("blocked_profile_id", userId);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => String(row.author_id)));
}

export async function findRepostMatches(userId: string, input: RepostMatchQuery): Promise<RepostMatchCard[]> {
  if (input.linkedBirthday) return [];
  if (input.editorialStatus === "draft" || input.editorialStatus === "cancelled") return [];
  if (!input.title?.trim() || !input.startsAt) return [];

  const { venueId, venueName } = await venueNameFor(input.venueId, input.locationLabel);
  const window = matchWindow(input.startsAt, Boolean(input.allDay));
  const db = createServiceClient();
  const { data, error } = await db
    .from("event_occurrences")
    .select(
      "id, starts_at, ends_at, all_day, timezone, cancelled, events!inner(id, title, description_html, starts_at, ends_at, all_day, timezone, venue_id, location_mode, online_url, site_url, tickets_url, author_id, visibility, editorial_status, deleted_at, linked_birthday, venues(name, address), profiles!events_author_id_fkey(display_name, slug, is_private, deleted_at))",
    )
    .eq("cancelled", false)
    .eq("events.visibility", "public")
    .eq("events.editorial_status", "published")
    .is("events.deleted_at", null)
    .gte("ends_at", new Date().toISOString())
    .gte("starts_at", window.from)
    .lte("starts_at", window.to);
  if (error) throw new Error(error.message);

  const blocked = await blockedAuthorIds(userId);
  const originals: CatalogExistingEvent[] = [];
  const cards = new Map<string, Omit<RepostMatchCard, "reasons">>();

  for (const row of data ?? []) {
    const event = nestedRecord(row.events);
    if (!event || event.linked_birthday) continue;
    const author = nestedRecord(event.profiles);
    if (!author || author.deleted_at || author.is_private) continue;
    const authorId = String(event.author_id ?? "");
    if (!authorId || authorId === userId || blocked.has(authorId)) continue;
    const venue = nestedRecord(event.venues);
    const occurrenceId = String(row.id);
    const place = placeLabel(
      event.location_mode === "online",
      venue?.name as string | undefined,
      venue?.address as string | undefined,
    );
    originals.push({
      id: String(event.id),
      title: String(event.title),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      venueId: (event.venue_id as string | null) ?? null,
      venueName: (venue?.name as string | undefined) ?? (event.location_mode === "online" ? "Online" : null),
      descriptionHtml: (event.description_html as string | null) ?? null,
      siteUrl: (event.site_url as string | null) ?? (event.online_url as string | null) ?? null,
      ticketsUrl: (event.tickets_url as string | null) ?? null,
      authorId,
      authorName: (author.display_name as string | undefined) ?? null,
      authorSlug: (author.slug as string | undefined) ?? null,
      allDay: Boolean(row.all_day),
      timezone: (row.timezone as string | null) ?? (event.timezone as string | null) ?? DEFAULT_TIMEZONE,
      occurrenceId,
    });
    cards.set(occurrenceId, {
      occurrenceId,
      eventId: String(event.id),
      title: String(event.title),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      allDay: Boolean(row.all_day),
      timezone: (row.timezone as string | null) ?? DEFAULT_TIMEZONE,
      place,
      authorName: String(author.display_name ?? "Autor"),
      authorSlug: (author.slug as string | undefined) ?? null,
    });
  }

  const candidate: CatalogCandidate = {
    title: input.title.trim(),
    descriptionHtml: input.descriptionHtml ?? null,
    startsAt: input.startsAt,
    endsAt: input.endsAt ?? input.startsAt,
    allDay: Boolean(input.allDay),
    timezone: input.timezone || DEFAULT_TIMEZONE,
    venueName: input.locationMode === "online" ? "Online" : venueName,
    siteUrl: input.siteUrl ?? input.onlineUrl ?? null,
    ticketsUrl: input.ticketsUrl ?? null,
    sourceUrl: input.siteUrl ?? input.ticketsUrl ?? input.onlineUrl ?? null,
    confidence: 1,
  };

  const match = matchCatalogEvent(candidate, originals, venueId);
  if (match.kind === "none") return [];

  return match.candidates.slice(0, MAX_MATCHES).flatMap((row) => {
    const occurrenceId = row.event.occurrenceId;
    const card = occurrenceId ? cards.get(occurrenceId) : undefined;
    if (!card) return [];
    return [{ ...card, reasons: row.reasons }];
  });
}

export async function assertNoRepostMatches(
  userId: string,
  input: RepostMatchQuery,
  opts: { independent?: boolean; skipRepostCheck?: boolean } = {},
) {
  if (opts.skipRepostCheck || opts.independent) return;
  const matches = await findRepostMatches(userId, input);
  if (matches.length > 0) throw new RepostMatchRequiredError(matches);
}
