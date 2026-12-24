import { z } from "zod";
import { isVenueVerified, type VenueRow } from "../lib/mappers.js";
import { catalogSchemaError, missingCatalogSchema, missingVenueSchema } from "../lib/schema-compat.js";
import { createServiceClient } from "../lib/supabase.js";
import { assertAdmin } from "./admin-access.js";
import { listPendingClaims } from "./venue-claims.js";
import { hasVenuePlacesSchema, uniqueVenueSlug, venueSlugBase } from "./venues.js";
import {
  catalogSourceSlugs,
  ensurePlatformPublisher,
  reassignCatalogFromSources,
  setCatalogSourceSlugs,
  type PlatformPublisher,
} from "./catalog-publisher.js";

export type AdminPlace = {
  venueId: string;
  name: string;
  slug: string | null;
  kind: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  websiteUrl: string | null;
  eventCount: number;
  verified: boolean;
  watch: boolean;
  lastSyncedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  sources: Array<{ id: string; kind: string; url: string; enabled: boolean }>;
};

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

function throwIfSchemaMissing(error: { code?: string; message: string } | null): void {
  if (!error) return;
  if (missingCatalogSchema(error)) throw catalogSchemaError(error);
  throw new Error(error.message);
}

export async function ensureFirstAdmin(): Promise<void> {
  const db = createServiceClient();
  const { count, error } = await db.from("admin_users").select("user_id", { count: "exact", head: true });
  if (error) {
    if (missingCatalogSchema(error)) return;
    throw new Error(error.message);
  }
  if ((count ?? 0) > 0) return;

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("id")
    .eq("slug", "gabimarin")
    .is("deleted_at", null)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  if (!profile) return;

  const { error: insertError } = await db.from("admin_users").upsert({ user_id: profile.id });
  throwIfSchemaMissing(insertError);
}

export async function catalogAuthorIds(publisherId: string): Promise<string[]> {
  const db = createServiceClient();
  const slugs = await catalogSourceSlugs();
  const { data, error } = await db.from("profiles").select("id").in("slug", slugs).is("deleted_at", null);
  if (error) throw new Error(error.message);
  return [...new Set([publisherId, ...(data ?? []).map((row) => row.id as string)])];
}

export async function listCatalogPlaces(): Promise<AdminPlace[]> {
  const db = createServiceClient();
  const publisher = await ensurePlatformPublisher();
  const authorIds = await catalogAuthorIds(publisher.id);

  const { data: events, error: eventsError } = await db
    .from("events")
    .select("venue_id")
    .in("author_id", authorIds)
    .is("deleted_at", null)
    .not("venue_id", "is", null);
  if (eventsError) throw new Error(eventsError.message);

  const counts = new Map<string, number>();
  for (const event of events ?? []) {
    const id = event.venue_id as string;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const { data: watched, error: watchedError } = await db.from("catalog_places").select("venue_id");
  throwIfSchemaMissing(watchedError);
  // También los que dieron de alta otras personas: ahí aparecen los duplicados del catálogo.
  const { data: publicPlaces, error: publicError } = await db
    .from("venues")
    .select("id")
    .eq("kind", "place")
    .order("created_at", { ascending: false })
    .limit(500);
  if (publicError && !missingVenueSchema(publicError)) throw new Error(publicError.message);
  const ids = [
    ...new Set([
      ...counts.keys(),
      ...(watched ?? []).map((row) => row.venue_id as string),
      ...(publicPlaces ?? []).map((row) => row.id as string),
    ]),
  ];
  if (ids.length === 0) return [];

  const [{ data: venues, error: venuesError }, { data: places, error: placesError }, { data: sources, error: sourcesError }] =
    await Promise.all([
      db.from("venues").select("*").in("id", ids),
      db.from("catalog_places").select("*").in("venue_id", ids),
      db.from("catalog_sources").select("id, venue_id, kind, url, enabled").in("venue_id", ids),
    ]);
  throwIfSchemaMissing(venuesError);
  throwIfSchemaMissing(placesError);
  throwIfSchemaMissing(sourcesError);

  const placeById = new Map((places ?? []).map((row) => [row.venue_id as string, row]));
  const sourcesByVenue = new Map<string, AdminPlace["sources"]>();
  for (const source of sources ?? []) {
    const list = sourcesByVenue.get(source.venue_id as string) ?? [];
    list.push({
      id: source.id as string,
      kind: source.kind as string,
      url: source.url as string,
      enabled: Boolean(source.enabled),
    });
    sourcesByVenue.set(source.venue_id as string, list);
  }

  return (venues ?? [])
    .map((venue) => {
      const place = placeById.get(venue.id as string);
      return {
        venueId: venue.id as string,
        name: venue.name as string,
        slug: ((venue as { slug?: string | null }).slug as string | null) ?? null,
        kind: ((venue as { kind?: string | null }).kind as string | null) ?? "address",
        address: (venue.address as string | null) ?? null,
        city: (venue.city as string | null) ?? null,
        zone: (venue.zone as string | null) ?? null,
        websiteUrl: ((venue as { website_url?: string | null }).website_url as string | null) ?? null,
        eventCount: counts.get(venue.id as string) ?? 0,
        verified: isVenueVerified(venue as VenueRow),
        watch: Boolean(place?.watch),
        lastSyncedAt: (place?.last_synced_at as string | null) ?? null,
        lastStatus: (place?.last_status as string | null) ?? null,
        lastError: (place?.last_error as string | null) ?? null,
        sources: sourcesByVenue.get(venue.id as string) ?? [],
      };
    })
    .sort((a, b) => b.eventCount - a.eventCount || a.name.localeCompare(b.name, "es"));
}

export async function setPlaceWatch(venueId: string, watch: boolean): Promise<void> {
  const db = createServiceClient();
  const placesReady = await hasVenuePlacesSchema();
  const { data: venue, error } = await db.from("venues").select("*").eq("id", venueId).maybeSingle();
  throwIfSchemaMissing(error);
  if (!venue) throw httpError(404, "Lugar no encontrado");

  if (watch && placesReady && (venue as { kind?: string | null }).kind !== "place") {
    await publishAddress(venueId, String(venue.name));
  }

  const { error: upsertError } = await db.from("catalog_places").upsert({
    venue_id: venueId,
    watch,
    updated_at: new Date().toISOString(),
  });
  throwIfSchemaMissing(upsertError);
}

async function publishAddress(venueId: string, name: string): Promise<void> {
  const publisher = await ensurePlatformPublisher();
  const { error } = await createServiceClient()
    .from("venues")
    .update({
      kind: "place",
      slug: await uniqueVenueSlug(venueSlugBase(name)),
      owner_id: publisher.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", venueId)
    .eq("kind", "address");
  throwIfSchemaMissing(error);
}

/** Convierte direcciones del catálogo en lugares con perfil. Las de otras personas quedan afuera. */
export async function promotePlaces(venueIds: string[]): Promise<{ promoted: number }> {
  if (!(await hasVenuePlacesSchema())) {
    throw httpError(503, "Falta aplicar en la base la migración de lugares.");
  }
  const wanted = new Set(venueIds);
  const pending = (await listCatalogPlaces()).filter(
    (place) => wanted.has(place.venueId) && place.kind !== "place",
  );
  for (const place of pending) await publishAddress(place.venueId, place.name);
  return { promoted: pending.length };
}

export async function mergePlaces(fromId: string, intoId: string): Promise<{ movedEvents: number }> {
  const catalogIds = new Set((await listCatalogPlaces()).map((place) => place.venueId));
  if (!catalogIds.has(fromId) || !catalogIds.has(intoId)) throw httpError(404, "Lugar no encontrado");
  const { data, error } = await createServiceClient().rpc("merge_venues", {
    p_from: fromId,
    p_into: intoId,
  });
  if (error?.code === "P0002") throw httpError(404, error.message);
  if (error?.code === "22023") throw httpError(400, error.message);
  throwIfSchemaMissing(error);
  return { movedEvents: Number(data ?? 0) };
}

const SourceSchema = z.object({
  kind: z.enum(["website", "agenda", "instagram", "tickets", "ics"]),
  url: z.string().url(),
});

export async function addCatalogSource(venueId: string, input: unknown) {
  const parsed = SourceSchema.parse(input);
  const { data, error } = await createServiceClient()
    .from("catalog_sources")
    .insert({ venue_id: venueId, kind: parsed.kind, url: parsed.url, enabled: true })
    .select("id, kind, url, enabled")
    .single();
  if (error?.code === "23505") throw httpError(409, "Esa fuente ya está cargada");
  if (error || !data) {
    throwIfSchemaMissing(error);
    throw new Error(error?.message ?? "No se pudo guardar la fuente");
  }
  return data;
}

export async function removeCatalogSource(sourceId: string): Promise<void> {
  const { error } = await createServiceClient().from("catalog_sources").delete().eq("id", sourceId);
  throwIfSchemaMissing(error);
}

const NewPlaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(),
  zone: z.string().trim().max(120).optional(),
  websiteUrl: z.string().url().optional(),
  watch: z.boolean().default(true),
  sources: z.array(SourceSchema).max(12).default([]),
});

export async function createCatalogPlace(input: unknown): Promise<AdminPlace> {
  const parsed = NewPlaceSchema.parse(input);
  const publisher = await ensurePlatformPublisher();
  const now = new Date().toISOString();
  const db = createServiceClient();
  const placesReady = await hasVenuePlacesSchema();
  const insert = placesReady
    ? {
        name: parsed.name,
        kind: "place",
        slug: await uniqueVenueSlug(venueSlugBase(parsed.name)),
        address: parsed.address ?? null,
        city: parsed.city ?? null,
        zone: parsed.zone ?? null,
        website_url: parsed.websiteUrl ?? null,
        created_by: publisher.id,
        owner_id: publisher.id,
        updated_at: now,
      }
    : {
        name: parsed.name,
        address: parsed.address ?? null,
        city: parsed.city ?? null,
        zone: parsed.zone ?? null,
        created_by: publisher.id,
      };
  const { data: venue, error } = await db.from("venues").insert(insert as never).select("id").single();
  if (error || !venue) {
    throwIfSchemaMissing(error);
    throw new Error(error?.message ?? "No se pudo crear el lugar");
  }

  const { error: placeError } = await db.from("catalog_places").insert({
    venue_id: venue.id,
    watch: parsed.watch,
    updated_at: now,
  });
  throwIfSchemaMissing(placeError);

  const sources = [
    ...(parsed.websiteUrl ? [{ kind: "website" as const, url: parsed.websiteUrl }] : []),
    ...parsed.sources,
  ];
  if (sources.length > 0) {
    const { error: sourceError } = await db.from("catalog_sources").insert(
      sources.map((source) => ({ venue_id: venue.id, kind: source.kind, url: source.url, enabled: true })),
    );
    if (sourceError && sourceError.code !== "23505") throwIfSchemaMissing(sourceError);
  }

  const places = await listCatalogPlaces();
  const created = places.find((place) => place.venueId === venue.id);
  if (!created) throw new Error("El lugar se creó pero no se pudo leer");
  return created;
}

export async function listReviewCriteria() {
  const { data, error } = await createServiceClient()
    .from("catalog_review_criteria")
    .select("key, label, description, enabled, sort_order")
    .order("sort_order");
  throwIfSchemaMissing(error);
  return data ?? [];
}

export async function updateReviewCriteria(items: Array<{ key: string; enabled: boolean }>) {
  const db = createServiceClient();
  for (const item of items) {
    const { error } = await db
      .from("catalog_review_criteria")
      .update({ enabled: item.enabled })
      .eq("key", item.key);
    throwIfSchemaMissing(error);
  }
  return listReviewCriteria();
}

export async function listAdmins() {
  const db = createServiceClient();
  const { data, error } = await db
    .from("admin_users")
    .select("user_id, created_at")
    .order("created_at");
  throwIfSchemaMissing(error);
  const ids = (data ?? []).map((row) => row.user_id as string);
  const { data: profiles, error: profileError } = ids.length
    ? await db.from("profiles").select("id, slug, display_name").in("id", ids)
    : { data: [], error: null };
  if (profileError) throw new Error(profileError.message);
  const byId = new Map((profiles ?? []).map((profile) => [profile.id as string, profile]));
  return (data ?? []).map((row) => {
    const profile = byId.get(row.user_id as string);
    return {
      userId: row.user_id as string,
      createdAt: row.created_at as string,
      slug: (profile?.slug as string | undefined) ?? null,
      displayName: (profile?.display_name as string | undefined) ?? null,
    };
  });
}

export async function addAdminBySlug(slug: string, addedBy: string) {
  const db = createServiceClient();
  const { data: profile, error } = await db
    .from("profiles")
    .select("id")
    .eq("slug", slug.trim().toLowerCase())
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile) throw httpError(404, "No hay un perfil con ese usuario");
  const { error: insertError } = await db.from("admin_users").upsert({
    user_id: profile.id,
    added_by: addedBy,
  });
  throwIfSchemaMissing(insertError);
  return listAdmins();
}

export async function removeAdmin(userId: string, actorId: string) {
  const db = createServiceClient();
  const { count, error: countError } = await db
    .from("admin_users")
    .select("user_id", { count: "exact", head: true });
  throwIfSchemaMissing(countError);
  if ((count ?? 0) <= 1) throw httpError(400, "Tiene que quedar al menos un admin");
  if (userId === actorId && (count ?? 0) <= 1) throw httpError(400, "No podés quitar el último admin");
  const { error } = await db.from("admin_users").delete().eq("user_id", userId);
  throwIfSchemaMissing(error);
  return listAdmins();
}

export async function listPendingReviews() {
  const { data, error } = await createServiceClient()
    .from("catalog_reviews")
    .select("id, venue_id, reasons, candidate, existing_event_id, match_candidates, created_at, venues(name)")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(50);
  throwIfSchemaMissing(error);
  return (data ?? []).map((row) => {
    const venue = Array.isArray(row.venues) ? row.venues[0] : row.venues;
    return {
      id: row.id as string,
      venueId: row.venue_id as string | null,
      venueName: (venue as { name?: string } | null)?.name ?? null,
      reasons: (row.reasons as string[]) ?? [],
      candidate: row.candidate,
      existingEventId: row.existing_event_id as string | null,
      matchCandidates: Array.isArray(row.match_candidates) ? row.match_candidates : [],
      createdAt: row.created_at as string,
    };
  });
}

export async function listRecentRuns() {
  const { data, error } = await createServiceClient()
    .from("catalog_runs")
    .select("id, started_at, finished_at, status, summary")
    .order("started_at", { ascending: false })
    .limit(10);
  throwIfSchemaMissing(error);
  return data ?? [];
}

export async function adminOverview() {
  const publisher = await ensurePlatformPublisher();
  const [places, criteria, admins, reviews, runs, sourceSlugs, claims] = await Promise.all([
    listCatalogPlaces(),
    listReviewCriteria(),
    listAdmins(),
    listPendingReviews(),
    listRecentRuns(),
    catalogSourceSlugs(),
    listPendingClaims(),
  ]);
  return {
    publisher: { id: publisher.id, name: publisher.name, slug: publisher.slug },
    sourceSlugs,
    places,
    criteria,
    admins,
    reviews,
    runs,
    claims,
  };
}

export async function reassignCatalog(actorId: string) {
  await assertAdmin(actorId);
  const publisher = await ensurePlatformPublisher();
  return reassignCatalogFromSources(publisher.id);
}

export type { PlatformPublisher };
