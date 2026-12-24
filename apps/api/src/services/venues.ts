import {
  CreateVenueSchema,
  SlugSchema,
  UpdateVenueSchema,
  normalizeContactEmail,
  normalizeInstagramHandle,
  normalizeWhatsAppPhone,
  slugify,
  type CreateVenueInput,
  type UpdateVenueInput,
} from "@agenda/domain";
import { randomUUID } from "node:crypto";
import { env } from "../config.js";
import { missingVenueSchema } from "../lib/schema-compat.js";
import { createServiceClient, createUserClient } from "../lib/supabase.js";
import {
  isVenueOwner,
  toVenueDto,
  toVenueOccurrenceDto,
  type VenueDto,
  type VenueOccurrenceDto,
  type VenueRow,
} from "../lib/mappers.js";
import { isAdmin } from "./admin-access.js";
import { placeDetails } from "./places.js";
import { ownMediaUrl } from "./profile-avatar.js";

export type { CreateVenueInput, UpdateVenueInput };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

export function venueSlugBase(name: string): string {
  const slug = slugify(name).slice(0, 55).replace(/-+$/g, "");
  return slug.length >= 2 ? slug : "lugar";
}

export function canViewVenue(
  row: Pick<VenueRow, "kind" | "owner_id" | "created_by">,
  viewerId: string | null | undefined,
): boolean {
  if ((row.kind ?? "address") === "place") return true;
  // La dirección pudo pasar al publicador del catálogo: quien la cargó la sigue usando.
  return isVenueOwner(row, viewerId) || Boolean(viewerId && row.created_by === viewerId);
}

export function canAssignVenue(
  row: Pick<VenueRow, "kind" | "owner_id" | "created_by">,
  candidateIds: Array<string | null | undefined>,
): boolean {
  if ((row.kind ?? "address") === "place") return true;
  const owners = new Set([row.owner_id, row.created_by].filter(Boolean));
  return candidateIds.some((id) => id != null && owners.has(id));
}

export function escapeIlike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function assertOwnMedia(userId: string, url: string | null | undefined, label: string) {
  if (url && !ownMediaUrl(userId, url)) {
    throw httpError(400, `${label} tiene que estar subida a tu cuenta`);
  }
}

function normalizeField(
  raw: string | null | undefined,
  normalize: (value: string) => string | null,
  message: string,
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw?.trim()) return null;
  const value = normalize(raw);
  if (!value) throw httpError(400, message);
  return value;
}

/** Solo las columnas que llegaron: la base puede no tenerlas todavía. */
export function venueProfileColumns(
  input: Pick<UpdateVenueInput, "venueType" | "instagram" | "whatsapp" | "email">,
): Record<string, string | null> {
  const columns = {
    venue_type: input.venueType,
    instagram_handle: normalizeField(input.instagram, normalizeInstagramHandle, "El Instagram del lugar no es válido"),
    whatsapp_phone: normalizeField(input.whatsapp, normalizeWhatsAppPhone, "El WhatsApp del lugar no es válido"),
    contact_email: normalizeField(input.email, normalizeContactEmail, "El email del lugar no es válido"),
  };
  return Object.fromEntries(
    Object.entries(columns).filter((entry): entry is [string, string | null] => entry[1] !== undefined),
  );
}

export async function hasVenuePlacesSchema(): Promise<boolean> {
  const { error } = await createServiceClient().from("venues").select("kind").limit(1);
  if (!error) return true;
  if (missingVenueSchema(error)) return false;
  throw new Error(error.message);
}

async function venueById(id: string): Promise<VenueRow | null> {
  const { data, error } = await createServiceClient()
    .from("venues")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as VenueRow | null) ?? null;
}

async function loadVenueByRef(ref: string): Promise<VenueRow | null> {
  const db = createServiceClient();
  if (!UUID_RE.test(ref) && !SlugSchema.safeParse(ref).success) return null;
  const query = UUID_RE.test(ref)
    ? db.from("venues").select("*").eq("id", ref)
    : db.from("venues").select("*").eq("slug", ref);
  const { data, error } = await query.maybeSingle();
  if (error) {
    // Production may still be on the pre-places schema, which has no slug.
    if (!UUID_RE.test(ref) && missingVenueSchema(error)) return null;
    throw new Error(error.message);
  }
  return (data as VenueRow | null) ?? null;
}

async function loadVisibleVenue(
  ref: string,
  viewerId: string | null | undefined,
): Promise<VenueRow | null> {
  const row = await loadVenueByRef(ref);
  if (!row || !canViewVenue(row, viewerId)) return null;
  return row;
}

export async function requirePlace(venueRef: string): Promise<VenueRow> {
  const row = await loadVenueByRef(venueRef);
  if (!row || (row.kind ?? "address") !== "place") throw httpError(404, "Venue not found");
  return row;
}

async function canAdminEdit(row: VenueRow, userId: string): Promise<boolean> {
  if ((row.kind ?? "address") !== "place") return false;
  return isAdmin(userId);
}

async function followersCount(venueId: string): Promise<number> {
  const { count, error } = await createServiceClient()
    .from("venue_follows")
    .select("follower_id", { head: true, count: "exact" })
    .eq("venue_id", venueId);
  if (error) {
    if (missingVenueSchema(error)) return 0;
    throw new Error(error.message);
  }
  return count ?? 0;
}

async function slugTaken(slug: string, excludeId?: string): Promise<boolean> {
  let query = createServiceClient()
    .from("venues")
    .select("id")
    .eq("kind", "place")
    .eq("slug", slug);
  if (excludeId) query = query.neq("id", excludeId);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function uniqueVenueSlug(base: string, excludeId?: string): Promise<string> {
  for (let n = 1; n <= 20; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`.slice(0, 64).replace(/-+$/g, "");
    if (!(await slugTaken(candidate, excludeId))) return candidate;
  }
  return `${base.slice(0, 55).replace(/-+$/g, "")}-${randomUUID().slice(0, 8)}`;
}

async function placeByGoogleId(googlePlaceId: string): Promise<VenueRow | null> {
  const { data, error } = await createServiceClient()
    .from("venues")
    .select("*")
    .eq("kind", "place")
    .eq("google_place_id", googlePlaceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as VenueRow | null) ?? null;
}

export async function createVenue(
  userId: string,
  input: CreateVenueInput,
): Promise<{ venue: VenueDto; created: boolean }> {
  const parsed = CreateVenueSchema.parse(input);
  if (!(await hasVenuePlacesSchema())) {
    return createLegacyVenue(userId, parsed);
  }
  const isPlace = parsed.kind === "place";

  if (!isPlace && parsed.slug) {
    throw httpError(400, "Una dirección suelta no tiene enlace público");
  }
  const profile = venueProfileColumns(parsed);
  if (
    !isPlace &&
    (parsed.avatarUrl || parsed.coverUrl || parsed.websiteUrl || parsed.bio || Object.values(profile).some(Boolean))
  ) {
    throw httpError(400, "Una dirección suelta no tiene perfil: creá un lugar o sacá esos datos");
  }
  assertOwnMedia(userId, parsed.avatarUrl, "La foto del lugar");
  assertOwnMedia(userId, parsed.coverUrl, "La portada del lugar");

  // El mismo lugar de Google es el mismo lugar de la app, lo cargue quien lo cargue.
  if (isPlace && parsed.googlePlaceId) {
    const existing = await placeByGoogleId(parsed.googlePlaceId);
    if (existing) return { venue: toVenueDto(existing, { viewerId: userId }), created: false };
  }

  let slug: string | null = null;
  if (isPlace) {
    if (parsed.slug) {
      if (await slugTaken(parsed.slug)) {
        throw httpError(409, "Ese enlace ya está en uso");
      }
      slug = parsed.slug;
    } else {
      slug = await uniqueVenueSlug(venueSlugBase(parsed.name));
    }
  }

  const area = await googleArea(isPlace ? parsed.googlePlaceId : null, parsed);
  const now = new Date().toISOString();
  const { data, error } = await createServiceClient()
    .from("venues")
    .insert({
      name: parsed.name,
      kind: parsed.kind,
      slug,
      address: parsed.address ?? null,
      city: area.city,
      zone: area.zone,
      country: parsed.country ?? null,
      ...profile,
      avatar_url: parsed.avatarUrl ?? null,
      cover_url: parsed.coverUrl ?? null,
      bio: parsed.bio ?? null,
      website_url: parsed.websiteUrl ?? null,
      google_place_id: parsed.googlePlaceId ?? null,
      created_by: userId,
      owner_id: userId,
      updated_at: now,
    })
    .select("*")
    .single();

  if (error?.code === "23505" && isPlace && parsed.googlePlaceId) {
    const existing = await placeByGoogleId(parsed.googlePlaceId);
    if (existing) return { venue: toVenueDto(existing, { viewerId: userId }), created: false };
  }
  if (error?.code === "23505") {
    throw httpError(409, "Ese lugar o su enlace ya existe");
  }
  if (error && missingVenueSchema(error)) {
    return createLegacyVenue(userId, parsed);
  }
  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo crear el lugar");
  }

  return { venue: toVenueDto(data as VenueRow, { viewerId: userId }), created: true };
}

/** Barrio y ciudad salen de Google cuando no se cargaron a mano. Si Google falla, el lugar se guarda igual. */
async function googleArea(
  googlePlaceId: string | null | undefined,
  known: { city?: string | null; zone?: string | null },
): Promise<{ city: string | null; zone: string | null }> {
  const area = { city: known.city || null, zone: known.zone || null };
  if (!googlePlaceId || (area.city && area.zone)) return area;
  const details = await placeDetails(googlePlaceId);
  return { city: area.city ?? details?.city ?? null, zone: area.zone ?? details?.zone ?? null };
}

async function createLegacyVenue(
  userId: string,
  parsed: CreateVenueInput,
): Promise<{ venue: VenueDto; created: boolean }> {
  const { data, error } = await createServiceClient()
    .from("venues")
    .insert({
      name: parsed.name,
      address: parsed.address ?? null,
      city: parsed.city ?? null,
      zone: parsed.zone ?? null,
      country: parsed.country ?? null,
      created_by: userId,
    })
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "No se pudo crear el lugar");
  }
  return { venue: toVenueDto(data as VenueRow, { viewerId: userId }), created: true };
}

/** Reuse or store a private address. Falls back when production has not applied the places migration. */
export async function findOrCreateAddressVenue(userId: string, locationLabel: string): Promise<string> {
  const db = createServiceClient();
  const label = locationLabel.trim();
  const name = label.split(",")[0]?.trim() || label;

  const modern = await db
    .from("venues")
    .select("id")
    .eq("kind", "address")
    .eq("created_by", userId)
    .eq("address", label)
    .limit(1)
    .maybeSingle();

  if (modern.error && !missingVenueSchema(modern.error)) {
    throw new Error(modern.error.message);
  }
  if (modern.data?.id) return modern.data.id as string;

  if (modern.error && missingVenueSchema(modern.error)) {
    return findOrCreateLegacyAddress(userId, name, label);
  }

  const inserted = await db
    .from("venues")
    .insert({ name, address: label, kind: "address", created_by: userId, owner_id: userId })
    .select("id")
    .single();
  if (inserted.error && missingVenueSchema(inserted.error)) {
    return findOrCreateLegacyAddress(userId, name, label);
  }
  if (inserted.error || !inserted.data) {
    throw new Error(inserted.error?.message ?? "No se pudo guardar el lugar");
  }
  return inserted.data.id as string;
}

async function findOrCreateLegacyAddress(userId: string, name: string, label: string): Promise<string> {
  const db = createServiceClient();
  const existing = await db
    .from("venues")
    .select("id")
    .eq("created_by", userId)
    .eq("address", label)
    .limit(1)
    .maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  if (existing.data?.id) return existing.data.id as string;

  const inserted = await db
    .from("venues")
    .insert({ name, address: label, created_by: userId })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    throw new Error(inserted.error?.message ?? "No se pudo guardar el lugar");
  }
  return inserted.data.id as string;
}

export async function updateVenue(
  userId: string,
  venueRef: string,
  input: UpdateVenueInput,
): Promise<VenueDto> {
  const parsed = UpdateVenueSchema.parse(input);
  const row = await loadVisibleVenue(venueRef, userId);
  if (!row) throw httpError(404, "Venue not found");
  if (!isVenueOwner(row, userId) && !(await canAdminEdit(row, userId))) {
    throw httpError(403, "Forbidden");
  }

  const isPlace = (row.kind ?? "address") === "place";
  if (parsed.kind !== undefined && parsed.kind !== row.kind) {
    if (isPlace) {
      throw httpError(400, "Un lugar público no se puede convertir en dirección");
    }
  }
  const becomesPlace = !isPlace && parsed.kind === "place";
  const profile = venueProfileColumns(parsed);
  if (
    !isPlace &&
    !becomesPlace &&
    (parsed.avatarUrl !== undefined ||
      parsed.coverUrl !== undefined ||
      parsed.websiteUrl !== undefined ||
      parsed.bio !== undefined ||
      Object.keys(profile).length > 0)
  ) {
    throw httpError(400, "Una dirección suelta no tiene perfil: convertila en lugar primero");
  }
  // La foto vigente pudo haberla subido el dueño anterior.
  if (parsed.avatarUrl !== row.avatar_url) assertOwnMedia(userId, parsed.avatarUrl, "La foto del lugar");
  if (parsed.coverUrl !== row.cover_url) assertOwnMedia(userId, parsed.coverUrl, "La portada del lugar");

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), ...profile };
  if (parsed.name !== undefined) patch.name = parsed.name;
  if (parsed.address !== undefined) patch.address = parsed.address;
  if (parsed.city !== undefined) patch.city = parsed.city;
  if (parsed.zone !== undefined) patch.zone = parsed.zone;
  if (parsed.country !== undefined) patch.country = parsed.country;
  if (parsed.avatarUrl !== undefined) patch.avatar_url = parsed.avatarUrl;
  if (parsed.coverUrl !== undefined) patch.cover_url = parsed.coverUrl;
  if (parsed.bio !== undefined) patch.bio = parsed.bio;
  if (parsed.websiteUrl !== undefined) patch.website_url = parsed.websiteUrl;
  if (parsed.googlePlaceId !== undefined) {
    patch.google_place_id = parsed.googlePlaceId;
  } else if (parsed.address !== undefined && (parsed.address || null) !== (row.address || null)) {
    // El mapa seguiría abriendo la ficha de Google de la dirección anterior.
    patch.google_place_id = null;
  }
  if (parsed.googlePlaceId && parsed.googlePlaceId !== row.google_place_id) {
    Object.assign(patch, await googleArea(parsed.googlePlaceId, parsed));
  }
  if (parsed.kind !== undefined) patch.kind = parsed.kind;

  if (parsed.slug !== undefined) {
    if (!isPlace && !becomesPlace) {
      throw httpError(400, "Una dirección suelta no tiene enlace público");
    }
    if (parsed.slug !== row.slug && (await slugTaken(parsed.slug, row.id))) {
      throw httpError(409, "Ese enlace ya está en uso");
    }
    patch.slug = parsed.slug;
  } else if (becomesPlace) {
    patch.slug = await uniqueVenueSlug(venueSlugBase(parsed.name ?? row.name), row.id);
  }

  const { data, error } = await createServiceClient()
    .from("venues")
    .update(patch)
    .eq("id", row.id)
    .select("*")
    .single();
  if (error?.code === "23505") {
    throw httpError(409, "Ese lugar o su enlace ya existe");
  }
  if (error && missingVenueSchema(error)) {
    throw httpError(503, "Falta aplicar en la base la migración de lugares.");
  }
  if (error || !data) throw new Error(error?.message ?? "No se pudo guardar el lugar");

  const updated = data as VenueRow;
  return toVenueDto(updated, {
    viewerId: userId,
    followersCount: updated.kind === "place" ? await followersCount(updated.id) : undefined,
  });
}

export async function getVenue(
  venueRef: string,
  viewerId?: string | null,
): Promise<VenueDto | null> {
  const row = await loadVisibleVenue(venueRef, viewerId);
  if (!row) return null;
  if ((row.kind ?? "address") !== "place") {
    return toVenueDto(row, { viewerId });
  }
  let isFollowing: boolean | undefined;
  if (viewerId) {
    const { data, error } = await createServiceClient()
      .from("venue_follows")
      .select("follower_id")
      .eq("venue_id", row.id)
      .eq("follower_id", viewerId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    isFollowing = Boolean(data);
  }
  return toVenueDto(row, {
    viewerId,
    followersCount: await followersCount(row.id),
    isFollowing,
  });
}

export type VenueSearchOptions = {
  q?: string;
  googlePlaceId?: string;
  limit?: number;
};

export async function searchVenues(
  viewerId: string | null | undefined,
  opts: VenueSearchOptions,
): Promise<VenueDto[]> {
  const placesReady = await hasVenuePlacesSchema();
  if (placesReady && opts.googlePlaceId) {
    const existing = await placeByGoogleId(opts.googlePlaceId);
    if (existing) return [toVenueDto(existing, { viewerId })];
  }

  const q = opts.q?.trim() ?? "";
  if (q.length < 2) return [];
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 20);
  const pattern = `%${escapeIlike(q)}%`;
  const db = createServiceClient();
  const byId = new Map<string, VenueRow>();

  async function collect(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>) {
    const { data, error } = await query;
    if (error) {
      throw Object.assign(new Error(error.message), { code: error.code });
    }
    for (const row of (data ?? []) as VenueRow[]) byId.set(row.id, row);
  }

  if (placesReady) {
    await collect(
      db.from("venues").select("*").eq("kind", "place").ilike("name", pattern).order("name").limit(12),
    );
    await collect(
      db.from("venues").select("*").eq("kind", "place").ilike("slug", pattern).order("name").limit(12),
    );
    for (const column of ["address", "city", "zone"] as const) {
      await collect(
        db.from("venues").select("*").eq("kind", "place").ilike(column, pattern).order("name").limit(12),
      );
    }
  }
  if (viewerId) {
    await collect(
      db.from("venues").select("*").eq("created_by", viewerId).ilike("address", pattern).order("name").limit(12),
    );
    await collect(
      db.from("venues").select("*").eq("created_by", viewerId).ilike("name", pattern).order("name").limit(12),
    );
  }

  const needle = q.toLocaleLowerCase("es");
  const slugNeedle = slugify(q);
  return [...byId.values()]
    .filter((row) => canViewVenue(row, viewerId))
    .sort((a, b) => {
      const rank = (row: VenueRow) => {
        if (row.slug && slugNeedle && row.slug === slugNeedle) return 0;
        if (row.name.toLocaleLowerCase("es").startsWith(needle)) return 1;
        return 2;
      };
      return (
        rank(a) - rank(b) ||
        Number(b.kind === "place") - Number(a.kind === "place") ||
        a.name.localeCompare(b.name, "es")
      );
    })
    .slice(0, limit)
    .map((row) => toVenueDto(row, { viewerId }));
}

export async function listVenueOccurrences(
  venueRef: string,
  viewer: { id?: string | null; jwt?: string },
  from: string,
  to: string,
): Promise<VenueOccurrenceDto[]> {
  const row = await requirePlace(venueRef);
  // La RPC reevalúa la audiencia con auth.uid(); nunca se confía en p_viewer
  // salvo cuando llama service_role.
  const db = createUserClient(viewer.jwt || env.SUPABASE_ANON_KEY);
  const { data, error } = await db.rpc("venue_occurrences", {
    p_venue_id: row.id,
    p_from: from,
    p_to: to,
    p_viewer: viewer.id ?? null,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((occurrence) =>
    toVenueOccurrenceDto(occurrence, row.avatar_url),
  );
}

export async function followVenue(
  userId: string,
  venueRef: string,
): Promise<{ following: boolean; followersCount: number }> {
  const row = await requirePlace(venueRef);
  if (isVenueOwner(row, userId)) {
    throw httpError(400, "Es tu lugar: no hace falta seguirlo");
  }
  const { error } = await createServiceClient()
    .from("venue_follows")
    .insert({ follower_id: userId, venue_id: row.id });
  if (error && error.code !== "23505") throw new Error(error.message);
  return { following: true, followersCount: await followersCount(row.id) };
}

export async function unfollowVenue(
  userId: string,
  venueRef: string,
): Promise<{ following: boolean; followersCount: number }> {
  const row = await requirePlace(venueRef);
  const { error } = await createServiceClient()
    .from("venue_follows")
    .delete()
    .eq("follower_id", userId)
    .eq("venue_id", row.id);
  if (error) throw new Error(error.message);
  return { following: false, followersCount: await followersCount(row.id) };
}

export async function assertVenueAssignable(
  venueId: string,
  candidateIds: Array<string | null | undefined>,
): Promise<VenueRow> {
  const row = await venueById(venueId);
  if (!row) throw httpError(400, "Ese lugar no existe");
  if (!canAssignVenue(row, candidateIds)) {
    throw httpError(403, "Esa dirección pertenece a otra persona");
  }
  return row;
}

export function labelMatchesVenue(
  row: Pick<VenueRow, "name" | "address">,
  label: string | null | undefined,
): boolean {
  const text = label?.trim();
  return Boolean(text) && (text === row.name.trim() || text === row.address?.trim());
}

/** La app móvil y el MCP devuelven el nombre como texto: si no cambió, el evento conserva su lugar. */
export async function venueMatchesLabel(
  venueId: string,
  label: string | null | undefined,
): Promise<boolean> {
  if (!label?.trim()) return false;
  const row = await venueById(venueId);
  return row ? labelMatchesVenue(row, label) : false;
}
