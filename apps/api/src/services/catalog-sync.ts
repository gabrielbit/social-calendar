import {
  catalogCandidateChanged,
  catalogCandidateKey,
  DEFAULT_TIMEZONE,
  evaluateCatalogReview,
  extractJsonLdEvents,
  extractOpenGraphImage,
  matchCatalogEvent,
  parseIcs,
  type CatalogCandidate,
  type CatalogExistingEvent,
  type CatalogReviewCriterion,
} from "@agenda/domain";
import { randomUUID } from "node:crypto";
import { env } from "../config.js";
import { createServiceClient } from "../lib/supabase.js";
import { createEvent, updateEventSeries } from "./events.js";
import { catalogMinConfidence, ensurePlatformPublisher } from "./catalog-publisher.js";
import { listReviewCriteria } from "./catalog-admin.js";

const FETCH_TIMEOUT_MS = 12_000;
const MAX_HTML_CHARS = 400_000;

type RunSummary = {
  places: number;
  created: number;
  updated: number;
  unchanged: number;
  review: number;
  errors: number;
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

async function existingEventsForVenue(venueId: string, publisherId: string): Promise<CatalogExistingEvent[]> {
  const { data, error } = await createServiceClient()
    .from("events")
    .select("id, title, starts_at, ends_at, venue_id, site_url, tickets_url, cover_image_url, price_label")
    .eq("venue_id", venueId)
    .eq("author_id", publisherId)
    .is("deleted_at", null)
    .gte("ends_at", new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString());
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: row.title as string,
    startsAt: row.starts_at as string,
    endsAt: row.ends_at as string,
    venueId: row.venue_id as string,
    siteUrl: (row.site_url as string | null) ?? null,
    ticketsUrl: (row.tickets_url as string | null) ?? null,
    coverImageUrl: (row.cover_image_url as string | null) ?? null,
    priceLabel: (row.price_label as string | null) ?? null,
  }));
}

async function publishCandidate(
  candidate: CatalogCandidate,
  venueId: string,
  existingId: string | null,
) {
  const publisher = await ensurePlatformPublisher();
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
  return createEvent(publisher.id, payload, {
    id: publisher.id,
    name: publisher.name,
    slug: publisher.slug,
    isPrivate: false,
    confirmed: true,
  });
}

async function queueReview(opts: {
  runId: string;
  venueId: string;
  candidate: CatalogCandidate;
  reasons: string[];
  existingEventId: string | null;
}) {
  const { error } = await createServiceClient().from("catalog_reviews").insert({
    run_id: opts.runId,
    venue_id: opts.venueId,
    reasons: opts.reasons,
    candidate: opts.candidate,
    existing_event_id: opts.existingEventId,
  });
  if (error) throw new Error(error.message);
}

export async function runCatalogSync(opts: { triggeredBy?: string | null; venueId?: string } = {}) {
  const db = createServiceClient();
  const publisher = await ensurePlatformPublisher();
  const criteria = (await listReviewCriteria()) as CatalogReviewCriterion[];
  const minConfidence = await catalogMinConfidence();

  const { data: run, error: runError } = await db
    .from("catalog_runs")
    .insert({ triggered_by: opts.triggeredBy ?? null, status: "running" })
    .select("id")
    .single();
  if (runError || !run) throw new Error(runError?.message ?? "No se pudo iniciar la corrida");

  const summary: RunSummary = { places: 0, created: 0, updated: 0, unchanged: 0, review: 0, errors: 0 };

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

        const existing = await existingEventsForVenue(venueId, publisher.id);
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
          const match = matchCatalogEvent(candidate, existing, venueId);
          const decision = evaluateCatalogReview(candidate, match, criteria, { minConfidence, duplicate });
          if (decision.review) {
            await queueReview({
              runId: run.id,
              venueId,
              candidate,
              reasons: decision.reasons,
              existingEventId: match.kind === "one" ? match.event.id : null,
            });
            summary.review += 1;
            continue;
          }

          if (match.kind === "one") {
            if (!catalogCandidateChanged(candidate, match.event) && !candidate.cancelled) {
              summary.unchanged += 1;
              continue;
            }
            await publishCandidate(candidate, venueId, match.event.id);
            summary.updated += 1;
            continue;
          }

          await publishCandidate(candidate, venueId, null);
          summary.created += 1;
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

export async function resolveCatalogReview(
  reviewId: string,
  action: "publish" | "dismiss",
  actorId: string,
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

  if (action === "publish") {
    const candidate = review.candidate as CatalogCandidate;
    if (!candidate.title || !candidate.startsAt || !review.venue_id) {
      throw httpError(400, "El hallazgo no tiene título, fecha o lugar para publicar");
    }
    await publishCandidate(candidate, review.venue_id as string, (review.existing_event_id as string | null) ?? null);
  }

  const { error: updateError } = await db.from("catalog_reviews").update({
    status: action === "publish" ? "published" : "dismissed",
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
