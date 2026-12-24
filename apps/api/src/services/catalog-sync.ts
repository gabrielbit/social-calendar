import {
  catalogCandidateKey,
  catalogOwnedAuthor,
  DEFAULT_TIMEZONE,
  decideCatalogSyncAction,
  evaluateCatalogReview,
  extractJsonLdEvents,
  extractOpenGraphImage,
  matchCatalogEvent,
  parseIcs,
  type CatalogCandidate,
  type CatalogExistingEvent,
  type CatalogMatchCandidate,
  type CatalogMatchResult,
  type CatalogReviewCriterion,
} from "@agenda/domain";
import { randomUUID } from "node:crypto";
import { env } from "../config.js";
import { createServiceClient } from "../lib/supabase.js";
import { eventCreateLockKey, withAdvisoryLock } from "../lib/advisory-lock.js";
import { createEvent, updateEventSeries } from "./events.js";
import { catalogMinConfidence, ensurePlatformPublisher } from "./catalog-publisher.js";
import { catalogAuthorIds, listReviewCriteria } from "./catalog-admin.js";
import { hasVenuePlacesSchema, uniqueVenueSlug, venueSlugBase } from "./venues.js";

const FETCH_TIMEOUT_MS = 12_000;
const MAX_HTML_CHARS = 400_000;
const MATCH_LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;

type RunSummary = {
  places: number;
  created: number;
  updated: number;
  unchanged: number;
  linked: number;
  review: number;
  errors: number;
};

type ReviewCandidateCard = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  venueName: string | null;
  authorName: string | null;
  authorSlug: string | null;
  reasons: string[];
};

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

function asHttpUrl(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

async function fetchText(url: string): Promise<{ body: string; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "User-Agent": "AgendaSocialCatalog/1.0", Accept: "text/html,application/ld+json,text/calendar,*/*" },
    });
    if (!response.ok) throw new Error(`La fuente respondió ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    const body = (await response.text()).slice(0, MAX_HTML_CHARS);
    return { body, contentType };
  } finally {
    clearTimeout(timer);
  }
}

function icsToCandidates(text: string, sourceUrl: string): CatalogCandidate[] {
  return parseIcs(text).map((event) => ({
    title: event.title,
    descriptionHtml: event.description ? `<p>${event.description}</p>` : null,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    allDay: event.allDay,
    timezone: DEFAULT_TIMEZONE,
    venueName: event.location ?? null,
    siteUrl: sourceUrl,
    ticketsUrl: null,
    priceLabel: null,
    isFree: false,
    coverImageUrl: null,
    sourceUrl,
    confidence: 0.86,
  }));
}

async function extractFromSource(kind: string, url: string): Promise<CatalogCandidate[]> {
  const { body, contentType } = await fetchText(url);
  if (kind === "ics" || /text\/calendar/i.test(contentType) || url.endsWith(".ics")) {
    return icsToCandidates(body, url);
  }

  const jsonLd = extractJsonLdEvents(body, url);
  const cover = extractOpenGraphImage(body);
  if (jsonLd.length > 0) {
    return jsonLd.map((event) => ({
      ...event,
      coverImageUrl: event.coverImageUrl ?? cover,
    }));
  }

  return [];
}

async function storeCover(publisherId: string, url: string | null | undefined): Promise<string | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const response = await fetch(url, { redirect: "follow" });
    if (!response.ok) return url;
    const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(type)) return url;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > 4 * 1024 * 1024) return url;
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "jpg";
    const path = `${publisherId}/catalog/${randomUUID()}.${ext}`;
    const { error } = await createServiceClient().storage.from("media").upload(path, buffer, {
      contentType: type,
      upsert: false,
    });
    if (error) return url;
    return `${env.SUPABASE_URL.replace(/\/$/, "")}/storage/v1/object/public/media/${path}`;
  } catch {
    return url;
  }
}

function nestedRecord(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (Array.isArray(value)) return nestedRecord(value[0]);
  if (typeof value === "object") return value as Record<string, unknown>;
  return null;
}

function reviewCards(candidates: CatalogMatchCandidate[]): ReviewCandidateCard[] {
  return candidates.map((row) => ({
    id: row.event.id,
    title: row.event.title,
    startsAt: row.event.startsAt,
    endsAt: row.event.endsAt,
    venueName: row.event.venueName ?? null,
    authorName: row.event.authorName ?? null,
    authorSlug: row.event.authorSlug ?? null,
    reasons: row.reasons,
  }));
}

async function publicOriginalsForVenue(venueId: string): Promise<CatalogExistingEvent[]> {
  const db = createServiceClient();
  const since = new Date(Date.now() - MATCH_LOOKBACK_MS).toISOString();
  const { data, error } = await db
    .from("event_occurrences")
    .select(
      "id, starts_at, ends_at, all_day, timezone, cancelled, events!inner(id, title, description_html, starts_at, ends_at, all_day, timezone, venue_id, site_url, tickets_url, cover_image_url, price_label, author_id, visibility, editorial_status, deleted_at, linked_birthday, venues(name), profiles!events_author_id_fkey(display_name, slug, is_private, deleted_at))",
    )
    .eq("cancelled", false)
    .eq("events.venue_id", venueId)
    .eq("events.visibility", "public")
    .eq("events.editorial_status", "published")
    .is("events.deleted_at", null)
    .gte("ends_at", since);
  if (error) throw new Error(error.message);

  const eventIds = [...new Set((data ?? []).map((row) => nestedRecord(row.events)?.id).filter((id): id is string => typeof id === "string"))];
  const linksByEvent = new Map<string, string[]>();
  if (eventIds.length > 0) {
    const { data: links, error: linksError } = await db
      .from("catalog_event_links")
      .select("event_id, source_url")
      .in("event_id", eventIds);
    if (linksError) throw new Error(linksError.message);
    for (const link of links ?? []) {
      const list = linksByEvent.get(link.event_id as string) ?? [];
      list.push(link.source_url as string);
      linksByEvent.set(link.event_id as string, list);
    }
  }

  const originals: CatalogExistingEvent[] = [];
  for (const row of data ?? []) {
    const event = nestedRecord(row.events);
    if (!event || event.linked_birthday) continue;
    const author = nestedRecord(event.profiles);
    if (!author || author.deleted_at || author.is_private) continue;
    const venue = nestedRecord(event.venues);
    originals.push({
      id: event.id as string,
      title: event.title as string,
      startsAt: row.starts_at as string,
      endsAt: row.ends_at as string,
      venueId: (event.venue_id as string | null) ?? null,
      venueName: (venue?.name as string | undefined) ?? null,
      descriptionHtml: (event.description_html as string | null) ?? null,
      siteUrl: (event.site_url as string | null) ?? null,
      ticketsUrl: (event.tickets_url as string | null) ?? null,
      coverImageUrl: (event.cover_image_url as string | null) ?? null,
      priceLabel: (event.price_label as string | null) ?? null,
      authorId: (event.author_id as string | null) ?? null,
      authorName: (author.display_name as string | undefined) ?? null,
      authorSlug: (author.slug as string | undefined) ?? null,
      allDay: Boolean(row.all_day),
      timezone: (row.timezone as string | null) ?? (event.timezone as string | null) ?? DEFAULT_TIMEZONE,
      occurrenceId: row.id as string,
      linkedSourceUrls: linksByEvent.get(event.id as string) ?? [],
    });
  }
  return originals;
}

async function findLinkedOriginal(
  candidate: CatalogCandidate,
  originals: CatalogExistingEvent[],
): Promise<CatalogExistingEvent | null> {
  if (!candidate.sourceUrl || !candidate.startsAt) return null;
  const { data, error } = await createServiceClient()
    .from("catalog_event_links")
    .select("event_id, occurrence_starts_at")
    .eq("source_url", candidate.sourceUrl)
    .eq("occurrence_starts_at", candidate.startsAt)
    .limit(5);
  if (error) throw new Error(error.message);
  for (const link of data ?? []) {
    const found = originals.find(
      (event) => event.id === link.event_id && event.startsAt === (link.occurrence_starts_at as string),
    );
    if (found) return found;
    const sameEvent = originals.find((event) => event.id === link.event_id);
    if (sameEvent) return sameEvent;
  }
  return null;
}

async function linkCatalogSource(
  event: CatalogExistingEvent,
  candidate: CatalogCandidate,
  venueId: string,
): Promise<void> {
  if (!candidate.sourceUrl || !candidate.startsAt) return;
  const { error } = await createServiceClient().from("catalog_event_links").upsert(
    {
      event_id: event.id,
      occurrence_id: event.occurrenceId ?? null,
      venue_id: venueId,
      source_url: candidate.sourceUrl,
      occurrence_starts_at: candidate.startsAt,
      candidate_title: candidate.title,
    },
    { onConflict: "event_id,source_url,occurrence_starts_at" },
  );
  if (error) throw new Error(error.message);
}

async function retractCatalogEvent(publisherId: string, eventId: string): Promise<void> {
  const { error } = await createServiceClient()
    .from("events")
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", eventId)
    .eq("author_id", publisherId)
    .is("deleted_at", null);
  if (error) throw new Error(error.message);
}

async function rematchCandidate(
  candidate: CatalogCandidate,
  venueId: string,
  excludeEventId?: string,
): Promise<{ originals: CatalogExistingEvent[]; match: CatalogMatchResult; linked: CatalogExistingEvent | null }> {
  const originals = (await publicOriginalsForVenue(venueId)).filter((event) => event.id !== excludeEventId);
  const linked = await findLinkedOriginal(candidate, originals);
  if (linked) {
    return {
      originals,
      linked,
      match: {
        kind: "one",
        event: linked,
        reasons: ["Fuente ya vinculada"],
        candidates: [{ event: linked, reasons: ["Fuente ya vinculada"], score: 1 }],
      },
    };
  }
  return { originals, linked: null, match: matchCatalogEvent(candidate, originals, venueId) };
}

async function ensureCatalogVenueAssignable(venueId: string): Promise<void> {
  if (!(await hasVenuePlacesSchema())) return;
  const publisher = await ensurePlatformPublisher();
  const db = createServiceClient();
  const { data: venue, error } = await db.from("venues").select("id, name, kind").eq("id", venueId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!venue || venue.kind === "place") return;
  const { error: promoteError } = await db
    .from("venues")
    .update({
      kind: "place",
      slug: await uniqueVenueSlug(venueSlugBase(String(venue.name))),
      owner_id: publisher.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", venueId)
    .eq("kind", "address");
  if (promoteError) throw new Error(promoteError.message);
}

async function publishCandidate(
  candidate: CatalogCandidate,
  venueId: string,
  existingId: string | null,
) {
  const publisher = await ensurePlatformPublisher();
  await ensureCatalogVenueAssignable(venueId);
  const cover = await storeCover(publisher.id, candidate.coverImageUrl);
  const startsAt = candidate.startsAt!;
  const endsAt = candidate.endsAt ?? new Date(Date.parse(startsAt) + 2 * 60 * 60 * 1000).toISOString();
  const payload = {
    title: candidate.title!,
    descriptionHtml: candidate.descriptionHtml ?? undefined,
    startsAt,
    endsAt,
    allDay: candidate.allDay,
    timezone: candidate.timezone || DEFAULT_TIMEZONE,
    locationMode: "physical" as const,
    venueId,
    siteUrl: asHttpUrl(candidate.siteUrl ?? candidate.sourceUrl),
    ticketsUrl: asHttpUrl(candidate.ticketsUrl),
    isFree: Boolean(candidate.isFree),
    priceLabel: candidate.priceLabel ?? undefined,
    coverImageUrl: asHttpUrl(cover),
    visibility: "public" as const,
    editorialStatus: candidate.cancelled ? ("cancelled" as const) : ("published" as const),
    allowContact: false,
    language: "es",
    galleryUrls: [],
    tagSlugs: [],
    linkedBirthday: false,
  };

  if (existingId) {
    return updateEventSeries(publisher.id, existingId, payload);
  }
  return createEvent(
    publisher.id,
    payload,
    {
      id: publisher.id,
      name: publisher.name,
      slug: publisher.slug,
      isPrivate: false,
      confirmed: true,
    },
    { skipRepostCheck: true },
  );
}

async function queueReview(opts: {
  runId: string;
  venueId: string;
  candidate: CatalogCandidate;
  reasons: string[];
  existingEventId: string | null;
  matchCandidates: ReviewCandidateCard[];
}) {
  const { error } = await createServiceClient().from("catalog_reviews").insert({
    run_id: opts.runId,
    venue_id: opts.venueId,
    reasons: opts.reasons,
    candidate: opts.candidate,
    existing_event_id: opts.existingEventId,
    match_candidates: opts.matchCandidates,
  });
  if (error) throw new Error(error.message);
}

async function applyCandidate(opts: {
  runId: string;
  venueId: string;
  candidate: CatalogCandidate;
  duplicate: boolean;
  criteria: CatalogReviewCriterion[];
  minConfidence: number;
  catalogAuthorIds: string[];
  summary: RunSummary;
}): Promise<void> {
  return withAdvisoryLock(
    eventCreateLockKey({
      title: opts.candidate.title,
      startsAt: opts.candidate.startsAt,
      venueId: opts.venueId,
    }),
    () => applyCandidateUnlocked(opts),
  );
}

async function applyCandidateUnlocked(opts: {
  runId: string;
  venueId: string;
  candidate: CatalogCandidate;
  duplicate: boolean;
  criteria: CatalogReviewCriterion[];
  minConfidence: number;
  catalogAuthorIds: string[];
  summary: RunSummary;
}): Promise<void> {
  const { candidate, venueId, catalogAuthorIds: ownedIds, summary } = opts;
  const first = await rematchCandidate(candidate, venueId);
  const review = evaluateCatalogReview(candidate, first.match, opts.criteria, {
    minConfidence: opts.minConfidence,
    duplicate: opts.duplicate,
  });
  const planned = decideCatalogSyncAction(candidate, first.match, review, ownedIds);

  if (planned.kind === "review") {
    await queueReview({
      runId: opts.runId,
      venueId,
      candidate,
      reasons: planned.reasons,
      existingEventId: planned.existingEventId,
      matchCandidates: reviewCards(planned.candidates),
    });
    summary.review += 1;
    return;
  }

  const fresh = await rematchCandidate(candidate, venueId);
  const freshReview = evaluateCatalogReview(candidate, fresh.match, opts.criteria, {
    minConfidence: opts.minConfidence,
    duplicate: opts.duplicate,
  });
  const action = decideCatalogSyncAction(candidate, fresh.match, freshReview, ownedIds);

  if (action.kind === "review") {
    await queueReview({
      runId: opts.runId,
      venueId,
      candidate,
      reasons: action.reasons,
      existingEventId: action.existingEventId,
      matchCandidates: reviewCards(action.candidates),
    });
    summary.review += 1;
    return;
  }

  if (action.kind === "link" || action.kind === "unchanged") {
    await linkCatalogSource(action.event, candidate, venueId);
    if (action.kind === "unchanged") summary.unchanged += 1;
    else summary.linked += 1;
    return;
  }

  if (action.kind === "update") {
    if (!catalogOwnedAuthor(action.event.authorId, ownedIds)) {
      await linkCatalogSource(action.event, candidate, venueId);
      summary.linked += 1;
      return;
    }
    await publishCandidate(candidate, venueId, action.event.id);
    await linkCatalogSource(action.event, candidate, venueId);
    summary.updated += 1;
    return;
  }

  const created = await publishCandidate(candidate, venueId, null);
  const createdId = created.event.id;
  const after = await rematchCandidate(candidate, venueId, createdId);
  if (after.match.kind === "one") {
    await retractCatalogEvent((await ensurePlatformPublisher()).id, createdId);
    if (catalogOwnedAuthor(after.match.event.authorId, ownedIds)) {
      await linkCatalogSource(after.match.event, candidate, venueId);
      summary.unchanged += 1;
    } else {
      await linkCatalogSource(after.match.event, candidate, venueId);
      summary.linked += 1;
    }
    return;
  }
  if (after.match.kind === "ambiguous") {
    await retractCatalogEvent((await ensurePlatformPublisher()).id, createdId);
    await queueReview({
      runId: opts.runId,
      venueId,
      candidate,
      reasons: ["ambiguous_match", ...(after.match.candidates[0]?.reasons ?? [])],
      existingEventId: null,
      matchCandidates: reviewCards(after.match.candidates),
    });
    summary.review += 1;
    return;
  }

  const originals = await publicOriginalsForVenue(venueId);
  const self = originals.find((event) => event.id === createdId);
  if (self) await linkCatalogSource(self, candidate, venueId);
  summary.created += 1;
}

export async function runCatalogSync(opts: { triggeredBy?: string | null; venueId?: string } = {}) {
  const db = createServiceClient();
  const publisher = await ensurePlatformPublisher();
  const criteria = (await listReviewCriteria()) as CatalogReviewCriterion[];
  const minConfidence = await catalogMinConfidence();
  const ownedIds = await catalogAuthorIds(publisher.id);

  const { data: run, error: runError } = await db
    .from("catalog_runs")
    .insert({ triggered_by: opts.triggeredBy ?? null, status: "running" })
    .select("id")
    .single();
  if (runError || !run) throw new Error(runError?.message ?? "No se pudo iniciar la corrida");

  const summary: RunSummary = { places: 0, created: 0, updated: 0, unchanged: 0, linked: 0, review: 0, errors: 0 };

  try {
    let placesQuery = db.from("catalog_places").select("venue_id").eq("watch", true);
    if (opts.venueId) placesQuery = placesQuery.eq("venue_id", opts.venueId);
    const { data: places, error: placesError } = await placesQuery;
    if (placesError) throw new Error(placesError.message);

    for (const place of places ?? []) {
      summary.places += 1;
      const venueId = place.venue_id as string;
      try {
        const { data: sources, error: sourcesError } = await db
          .from("catalog_sources")
          .select("kind, url")
          .eq("venue_id", venueId)
          .eq("enabled", true);
        if (sourcesError) throw new Error(sourcesError.message);
        if (!sources?.length) {
          await db.from("catalog_places").update({
            last_synced_at: new Date().toISOString(),
            last_status: "sin_fuentes",
            last_error: "Marcá al menos una URL fuente para este lugar.",
            updated_at: new Date().toISOString(),
          }).eq("venue_id", venueId);
          continue;
        }

        const seen = new Set<string>();
        const candidates: CatalogCandidate[] = [];
        for (const source of sources) {
          const extracted = await extractFromSource(source.kind as string, source.url as string);
          candidates.push(...extracted);
        }

        for (const candidate of candidates) {
          const key = catalogCandidateKey(candidate);
          const duplicate = seen.has(key);
          seen.add(key);
          await applyCandidate({
            runId: run.id,
            venueId,
            candidate,
            duplicate,
            criteria,
            minConfidence,
            catalogAuthorIds: ownedIds,
            summary,
          });
        }

        await db.from("catalog_places").update({
          last_synced_at: new Date().toISOString(),
          last_status: "ok",
          last_error: null,
          updated_at: new Date().toISOString(),
        }).eq("venue_id", venueId);
      } catch (error) {
        summary.errors += 1;
        const message = error instanceof Error ? error.message : String(error);
        await db.from("catalog_places").update({
          last_synced_at: new Date().toISOString(),
          last_status: "error",
          last_error: message.slice(0, 500),
          updated_at: new Date().toISOString(),
        }).eq("venue_id", venueId);
      }
    }

    await db.from("catalog_runs").update({
      status: "done",
      finished_at: new Date().toISOString(),
      summary,
    }).eq("id", run.id);
    return { runId: run.id, summary };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("catalog_runs").update({
      status: "failed",
      finished_at: new Date().toISOString(),
      summary: { ...summary, error: message },
    }).eq("id", run.id);
    throw error;
  }
}

async function publicEventById(eventId: string): Promise<CatalogExistingEvent | null> {
  const { data, error } = await createServiceClient()
    .from("events")
    .select(
      "id, title, description_html, starts_at, ends_at, all_day, timezone, venue_id, site_url, tickets_url, cover_image_url, price_label, author_id, visibility, editorial_status, deleted_at, venues(name), profiles!events_author_id_fkey(display_name, slug, is_private, deleted_at)",
    )
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.deleted_at || data.visibility !== "public" || data.editorial_status !== "published") return null;
  const author = nestedRecord(data.profiles);
  if (!author || author.deleted_at || author.is_private) return null;
  const venue = nestedRecord(data.venues);
  return {
    id: data.id as string,
    title: data.title as string,
    startsAt: data.starts_at as string,
    endsAt: data.ends_at as string,
    venueId: (data.venue_id as string | null) ?? null,
    venueName: (venue?.name as string | undefined) ?? null,
    descriptionHtml: (data.description_html as string | null) ?? null,
    siteUrl: (data.site_url as string | null) ?? null,
    ticketsUrl: (data.tickets_url as string | null) ?? null,
    coverImageUrl: (data.cover_image_url as string | null) ?? null,
    priceLabel: (data.price_label as string | null) ?? null,
    authorId: (data.author_id as string | null) ?? null,
    authorName: (author.display_name as string | undefined) ?? null,
    authorSlug: (author.slug as string | undefined) ?? null,
    allDay: Boolean(data.all_day),
    timezone: (data.timezone as string | null) ?? DEFAULT_TIMEZONE,
  };
}

export async function resolveCatalogReview(
  reviewId: string,
  action: "publish" | "dismiss" | "link",
  actorId: string,
  eventId?: string,
) {
  const db = createServiceClient();
  const { data: review, error } = await db
    .from("catalog_reviews")
    .select("*")
    .eq("id", reviewId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!review) throw httpError(404, "Revisión no encontrada");
  if (review.status !== "pending") throw httpError(400, "Esa revisión ya se resolvió");

  const candidate = review.candidate as CatalogCandidate;
  const venueId = review.venue_id as string | null;
  const publisher = await ensurePlatformPublisher();
  const ownedIds = await catalogAuthorIds(publisher.id);

  if (action === "link") {
    if (!eventId) throw httpError(400, "Elegí el original para vincular la fuente");
    if (!venueId || !candidate.startsAt) throw httpError(400, "El hallazgo no tiene fecha o lugar para vincular");
    const originals = await publicOriginalsForVenue(venueId);
    const chosen =
      originals.find((event) => event.id === eventId) ??
      (await publicEventById(eventId));
    if (!chosen) throw httpError(400, "Ese original ya no está publicado");
    const rematch = matchCatalogEvent(candidate, originals, venueId);
    const stillVisible =
      rematch.kind === "none" ||
      rematch.candidates.some((row) => row.event.id === eventId) ||
      chosen.id === eventId;
    if (!stillVisible) throw httpError(409, "Ese original cambió. Recargá la revisión.");
    await linkCatalogSource(chosen, candidate, venueId);
    if (catalogOwnedAuthor(chosen.authorId, ownedIds) && candidate.title && candidate.startsAt) {
      const fresh = await rematchCandidate(candidate, venueId);
      if (fresh.match.kind === "one" && fresh.match.event.id === chosen.id) {
        await publishCandidate(candidate, venueId, chosen.id);
      }
    }
  }

  if (action === "publish") {
    if (!candidate.title || !candidate.startsAt || !venueId) {
      throw httpError(400, "El hallazgo no tiene título, fecha o lugar para publicar");
    }
    const fresh = await rematchCandidate(candidate, venueId);
    if (fresh.match.kind === "one") {
      if (catalogOwnedAuthor(fresh.match.event.authorId, ownedIds)) {
        await publishCandidate(candidate, venueId, fresh.match.event.id);
      } else {
        await linkCatalogSource(fresh.match.event, candidate, venueId);
        const { error: linkedError } = await db.from("catalog_reviews").update({
          status: "linked",
          resolved_at: new Date().toISOString(),
          resolved_by: actorId,
        }).eq("id", reviewId);
        if (linkedError) throw new Error(linkedError.message);
        return { ok: true, linked: true };
      }
    } else {
      const existingId =
        review.existing_event_id && catalogOwnedAuthor(
          (await publicEventById(review.existing_event_id as string))?.authorId,
          ownedIds,
        )
          ? (review.existing_event_id as string)
          : null;
      await publishCandidate(candidate, venueId, existingId);
    }
  }

  const { error: updateError } = await db.from("catalog_reviews").update({
    status: action === "publish" ? "published" : action === "link" ? "linked" : "dismissed",
    resolved_at: new Date().toISOString(),
    resolved_by: actorId,
  }).eq("id", reviewId);
  if (updateError) throw new Error(updateError.message);
  return { ok: true };
}

export async function lastCatalogRunAt(): Promise<string | null> {
  const { data, error } = await createServiceClient()
    .from("catalog_runs")
    .select("finished_at, started_at")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.finished_at as string | null) ?? (data?.started_at as string | null) ?? null;
}
