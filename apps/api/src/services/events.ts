import {
  CreateEventSchema,
  PLATFORM_PUBLISHER_SLUG,
  sanitizeHtml,
  slugify,
  type CreateEventInput,
  normalizeContactEmail,
  normalizeInstagramHandle,
  normalizeWhatsAppPhone,
} from "@agenda/domain";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "../config.js";
import { createServiceClient, createUserClient } from "../lib/supabase.js";
import { toOccurrenceDto, type OccurrenceDto } from "../lib/mappers.js";
import { eventCreateLockKey, withAdvisoryLock } from "../lib/advisory-lock.js";
import { planSchedule } from "./event-schedule.js";
import { authorIdForEventEditor, authorIdForOccurrenceEditor, publisherConfirmation } from "./event-editor.js";
import { assertNoRepostMatches, findRepostMatches, RepostMatchRequiredError } from "./event-repost-matches.js";
import { assertVenueAssignable, findOrCreateAddressVenue, venueMatchesLabel } from "./venues.js";

export const PublisherSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  slug: z.string().min(1).max(64),
  isPrivate: z.boolean(),
  confirmed: z.literal(true),
});

type Publisher = z.infer<typeof PublisherSchema>;

function validateLinks(input: Pick<CreateEventInput, "onlineUrl" | "siteUrl" | "ticketsUrl">) {
  for (const url of [input.onlineUrl, input.siteUrl, input.ticketsUrl]) {
    if (url && !/^https?:\/\//i.test(url)) {
      throw new Error("Los enlaces deben comenzar con https:// o http://.");
    }
  }
}

export const RecurrenceScopeSchema = z.enum(["this", "following", "all"]);
export type RecurrenceScope = z.infer<typeof RecurrenceScopeSchema>;

const UpdateEventSchema = CreateEventSchema.partial().extend({
  title: z.string().trim().min(1).max(200).optional(),
  editorialStatus: z.enum(["draft", "published", "cancelled"]).optional(),
  publisher: PublisherSchema.optional(),
  occurrenceId: z.string().uuid().optional(),
  scope: RecurrenceScopeSchema.optional(),
});

export type UpdateEventInput = z.infer<typeof UpdateEventSchema>;

export function sanitizeDescriptionHtml(html: string | undefined | null): string | null {
  if (!html) return null;
  return sanitizeHtml(html);
}

function invalidContact(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400 });
}

async function venueIdFromLabel(
  userId: string,
  locationLabel: string | null | undefined,
): Promise<string | null | undefined> {
  if (locationLabel === undefined) return undefined;
  if (!locationLabel || !locationLabel.trim()) return null;
  return findOrCreateAddressVenue(userId, locationLabel);
}

function requiredNormalize<T>(
  raw: string | null | undefined,
  normalize: (value: string | null | undefined) => T | null,
  message: string,
): T | null {
  if (raw === undefined || raw === null || raw.trim() === "") return null;
  const normalized = normalize(raw);
  if (!normalized) throw invalidContact(message);
  return normalized;
}

type ContactPatch = {
  allow_contact: boolean;
  contact_instagram: string | null;
  contact_whatsapp: string | null;
  contact_email: string | null;
  contact_type: "url" | "whatsapp" | "email" | null;
  contact_value: string | null;
};

function legacyContactChannels(contact: CreateEventInput["contact"]): {
  instagram: string | null;
  whatsapp: string | null;
  email: string | null;
} {
  if (!contact) return { instagram: null, whatsapp: null, email: null };
  if (contact.type === "whatsapp") {
    return { instagram: null, whatsapp: normalizeWhatsAppPhone(contact.value), email: null };
  }
  if (contact.type === "email") {
    return { instagram: null, whatsapp: null, email: normalizeContactEmail(contact.value) };
  }
  const instagram = normalizeInstagramHandle(contact.value);
  return { instagram, whatsapp: null, email: null };
}

function toLegacyContact(channels: {
  instagram: string | null;
  whatsapp: string | null;
  email: string | null;
}): { type: "url" | "whatsapp" | "email"; value: string } | { type: null; value: null } {
  if (channels.whatsapp) return { type: "whatsapp", value: channels.whatsapp };
  if (channels.email) return { type: "email", value: channels.email };
  if (channels.instagram) return { type: "url", value: `https://instagram.com/${channels.instagram}` };
  return { type: null, value: null };
}

async function resolveEventContact(
  userId: string,
  input: {
    allowContact?: boolean;
    contactInstagram?: string | null;
    contactWhatsapp?: string | null;
    contactEmail?: string | null;
    contact?: CreateEventInput["contact"];
  },
  opts: { fillFromProfile: boolean },
): Promise<ContactPatch> {
  const db = createServiceClient();
  const { data: profile } = opts.fillFromProfile
    ? await db
        .from("profiles")
        .select("instagram_handle, whatsapp_phone, contact_email, allow_contact")
        .eq("id", userId)
        .maybeSingle()
    : { data: null };

  const allowContact = input.allowContact ?? profile?.allow_contact ?? true;
  const legacy = legacyContactChannels(input.contact);

  const instagram = input.contactInstagram !== undefined
    ? requiredNormalize(input.contactInstagram, normalizeInstagramHandle, "Usuario de Instagram inválido")
    : legacy.instagram;
  const whatsapp = input.contactWhatsapp !== undefined
    ? requiredNormalize(input.contactWhatsapp, normalizeWhatsAppPhone, "WhatsApp inválido. Usá código de país, por ejemplo +54 9 11…")
    : legacy.whatsapp;
  const email = input.contactEmail !== undefined
    ? requiredNormalize(input.contactEmail, normalizeContactEmail, "Email de contacto inválido")
    : legacy.email;

  // El evento hereda el contacto del perfil solo si no declaró ningún canal
  // propio: heredar canal por canal mezclaba ambos contactos en la misma vista.
  const declaredOwnContact = Boolean(instagram || whatsapp || email);
  const inherited = !declaredOwnContact && opts.fillFromProfile && allowContact
    ? {
        instagram: profile?.instagram_handle ?? null,
        whatsapp: profile?.whatsapp_phone ?? null,
        email: profile?.contact_email ?? null,
      }
    : { instagram, whatsapp, email };

  const channels = allowContact
    ? inherited
    : { instagram: null, whatsapp: null, email: null };
  const legacyOut = toLegacyContact(channels);

  return {
    allow_contact: allowContact,
    contact_instagram: channels.instagram,
    contact_whatsapp: channels.whatsapp,
    contact_email: channels.email,
    contact_type: legacyOut.type,
    contact_value: legacyOut.value,
  };
}

export async function saveEventSchedule(
  authorId: string,
  patch: Record<string, unknown>,
  rows: ReturnType<typeof planSchedule> | null,
  tagSlugs?: string[],
  publisher?: Publisher,
  existing?: { id: string; updated_at: string },
) {
  const { data, error } = await createServiceClient().rpc("save_event_schedule", {
    p_author_id: authorId,
    p_event_id: existing?.id ?? null,
    p_version: existing?.updated_at ?? null,
    p_rows: rows,
    p_patch: patch,
    p_tags: tagSlugs ?? null,
    p_publisher: publisher ?? null,
  });
  if (error) {
    throw Object.assign(new Error(error.message), { statusCode: error.code === "40001" ? 409 : 400 });
  }
  return {
    event: mapEvent(data.event),
    occurrences: (data.occurrences as Record<string, unknown>[]).map(mapOccurrence),
  };
}

export async function createEvent(
  userId: string,
  input: CreateEventInput,
  publisher?: Publisher,
  opts: { independent?: boolean; skipRepostCheck?: boolean } = {},
) {
  const parsed = CreateEventSchema.parse(input);
  validateLinks(parsed);
  if (publisher && parsed.locationMode !== "online" && !parsed.locationLabel?.trim() && !parsed.venueId) {
    throw new Error("Indicá dónde se hace el plan o elegí online.");
  }
  if (opts.skipRepostCheck || opts.independent) {
    return createEventUnlocked(userId, parsed, publisher, opts);
  }
  return withAdvisoryLock(eventCreateLockKey(parsed), () => createEventUnlocked(userId, parsed, publisher, opts));
}

async function retractOwnEvent(userId: string, eventId: string) {
  const { error } = await createServiceClient()
    .from("events")
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", eventId)
    .eq("author_id", userId)
    .is("deleted_at", null);
  if (error) throw new Error(error.message);
}

async function eventIsOldest(eventId: string, otherIds: string[]): Promise<boolean> {
  const ids = [eventId, ...otherIds];
  const { data, error } = await createServiceClient().from("events").select("id, created_at").in("id", ids);
  if (error) throw new Error(error.message);
  const rows = [...(data ?? [])].sort((a, b) => {
    const byTime = String(a.created_at).localeCompare(String(b.created_at));
    return byTime !== 0 ? byTime : String(a.id).localeCompare(String(b.id));
  });
  if (!rows.some((row) => String(row.id) === eventId)) return true;
  return String(rows[0]?.id) === eventId;
}

async function createEventUnlocked(
  userId: string,
  parsed: CreateEventInput,
  publisher: Publisher | undefined,
  opts: { independent?: boolean; skipRepostCheck?: boolean },
) {
  const db = createServiceClient();
  await assertNoRepostMatches(userId, parsed, opts);

  const { data: agenda, error: agendaError } = await db
    .from("agendas")
    .select("id")
    .eq("owner_id", userId)
    .eq("is_primary", true)
    .maybeSingle();

  if (agendaError || !agenda) {
    throw new Error(agendaError?.message ?? "Primary agenda not found");
  }

  const slug = parsed.slug ?? `${(slugify(parsed.title) || "plan").slice(0, 55).replace(/-$/, "")}-${randomUUID().slice(0, 8)}`;
  const descriptionHtml = sanitizeDescriptionHtml(parsed.descriptionHtml);
  const dates = {
    starts_at: parsed.startsAt,
    ends_at: parsed.endsAt,
    all_day: parsed.allDay,
    timezone: parsed.timezone,
    rrule: parsed.rrule ?? null,
  };
  const rows = planSchedule(dates);
  if (
    publisher &&
    publisher.slug !== PLATFORM_PUBLISHER_SLUG &&
    parsed.editorialStatus === "published" &&
    !rows.some(row => Date.parse(row.ends_at) > Date.now())
  ) {
    throw new Error("El plan ya terminó. Revisá la fecha antes de publicar.");
  }
  const contact = await resolveEventContact(userId, publisher ? { allowContact: false, ...parsed } : parsed, {
    fillFromProfile: !publisher,
  });
  if (parsed.venueId !== undefined && parsed.venueId !== null) {
    await assertVenueAssignable(parsed.venueId, [userId, publisher?.id]);
  }
  const venueId =
    parsed.venueId !== undefined && parsed.venueId !== null
      ? parsed.venueId
      : ((await venueIdFromLabel(userId, parsed.locationLabel)) ?? null);

  const saved = await saveEventSchedule(
    userId,
    {
      agenda_id: agenda.id,
      slug,
      title: parsed.title,
      description_html: descriptionHtml,
      visibility: parsed.visibility ?? (publisher ? "public" : "shared"),
      editorial_status: parsed.editorialStatus,
      ...dates,
      location_mode: parsed.locationMode,
      venue_id: venueId,
      online_url: parsed.onlineUrl ?? null,
      site_url: parsed.siteUrl ?? null,
      tickets_url: parsed.ticketsUrl ?? null,
      is_free: parsed.isFree,
      price_label: parsed.priceLabel ?? null,
      ticket_deadline_at: parsed.ticketDeadlineAt ?? null,
      ...contact,
      capacity: parsed.capacity ?? null,
      language: parsed.language,
      age_restriction: parsed.ageRestriction ?? null,
      accessibility_notes: parsed.accessibilityNotes ?? null,
      cover_image_url: parsed.coverImageUrl ?? null,
      gallery_urls: parsed.galleryUrls,
      linked_birthday: parsed.linkedBirthday,
    },
    rows,
    parsed.tagSlugs,
    publisher,
  );

  if (!opts.skipRepostCheck && !opts.independent) {
    const matches = await findRepostMatches(userId, { ...parsed, venueId });
    const otherIds = [...new Set(matches.map((match) => match.eventId))];
    if (otherIds.length > 0 && !(await eventIsOldest(String(saved.event.id), otherIds))) {
      await retractOwnEvent(userId, String(saved.event.id));
      throw new RepostMatchRequiredError(matches);
    }
  }

  return saved;
}

export async function updateEvent(userId: string, eventId: string, input: UpdateEventInput) {
  const authorId = await authorIdForEventEditor(userId, eventId);
  const nextInput = authorId === userId ? input : { ...input, publisher: await publisherConfirmation(authorId) };
  const parsed = UpdateEventSchema.parse(nextInput);
  if (parsed.occurrenceId) {
    const { applyScopedEventUpdate } = await import("./event-scope.js");
    return applyScopedEventUpdate(authorId, eventId, parsed);
  }
  return updateEventSeries(authorId, eventId, parsed);
}

export async function updateEventSeries(userId: string, eventId: string, input: UpdateEventInput) {
  const db = createServiceClient();
  const parsed = UpdateEventSchema.parse(input);
  validateLinks(parsed);

  const { data: existing, error: existingError } = await db
    .from("events")
    .select("*")
    .eq("id", eventId)
    .eq("author_id", userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (existingError) throw new Error(existingError.message);
  if (!existing) throw new Error("Event not found");
  if (!parsed.publisher && (
    (parsed.visibility !== undefined && parsed.visibility !== existing.visibility) ||
    (parsed.editorialStatus === "published" && existing.editorial_status !== "published")
  )) {
    throw new Error("Confirmá tu nombre y audiencia antes de publicar.");
  }

  const patch: Record<string, unknown> = {};

  if (parsed.title !== undefined) patch.title = parsed.title;
  if (parsed.slug !== undefined) patch.slug = parsed.slug;
  if (parsed.descriptionHtml !== undefined) {
    patch.description_html = sanitizeDescriptionHtml(parsed.descriptionHtml);
  }
  if (parsed.visibility !== undefined) patch.visibility = parsed.visibility;
  if (parsed.editorialStatus !== undefined) patch.editorial_status = parsed.editorialStatus;
  if (parsed.startsAt !== undefined) patch.starts_at = parsed.startsAt;
  if (parsed.endsAt !== undefined) patch.ends_at = parsed.endsAt;
  if (parsed.allDay !== undefined) patch.all_day = parsed.allDay;
  if (parsed.timezone !== undefined) patch.timezone = parsed.timezone;
  if (parsed.rrule !== undefined) patch.rrule = parsed.rrule;
  if (parsed.locationMode !== undefined) patch.location_mode = parsed.locationMode;
  if (parsed.locationLabel !== undefined) {
    const unchanged =
      existing.venue_id && (await venueMatchesLabel(existing.venue_id as string, parsed.locationLabel));
    if (!unchanged) patch.venue_id = (await venueIdFromLabel(userId, parsed.locationLabel)) ?? null;
  } else if (parsed.venueId !== undefined) {
    if (parsed.venueId !== null) {
      await assertVenueAssignable(parsed.venueId, [userId, parsed.publisher?.id]);
    }
    patch.venue_id = parsed.venueId;
  }
  if (parsed.onlineUrl !== undefined) patch.online_url = parsed.onlineUrl;
  if (parsed.siteUrl !== undefined) patch.site_url = parsed.siteUrl;
  if (parsed.ticketsUrl !== undefined) patch.tickets_url = parsed.ticketsUrl;
  if (parsed.isFree !== undefined) patch.is_free = parsed.isFree;
  if (parsed.priceLabel !== undefined) patch.price_label = parsed.priceLabel;
  if (parsed.ticketDeadlineAt !== undefined) patch.ticket_deadline_at = parsed.ticketDeadlineAt;
  if (
    parsed.allowContact !== undefined ||
    parsed.contactInstagram !== undefined ||
    parsed.contactWhatsapp !== undefined ||
    parsed.contactEmail !== undefined ||
    parsed.contact !== undefined
  ) {
    Object.assign(
      patch,
      await resolveEventContact(userId, parsed, { fillFromProfile: false }),
    );
  }
  if (parsed.capacity !== undefined) patch.capacity = parsed.capacity;
  if (parsed.language !== undefined) patch.language = parsed.language;
  if (parsed.ageRestriction !== undefined) patch.age_restriction = parsed.ageRestriction;
  if (parsed.accessibilityNotes !== undefined) patch.accessibility_notes = parsed.accessibilityNotes;
  if (parsed.coverImageUrl !== undefined) patch.cover_image_url = parsed.coverImageUrl;
  if (parsed.galleryUrls !== undefined) patch.gallery_urls = parsed.galleryUrls;
  if (parsed.linkedBirthday !== undefined) patch.linked_birthday = parsed.linkedBirthday;

  const next = {
    starts_at: parsed.startsAt ?? existing.starts_at,
    ends_at: parsed.endsAt ?? existing.ends_at,
    all_day: parsed.allDay ?? existing.all_day,
    timezone: parsed.timezone ?? existing.timezone,
    rrule: parsed.rrule === undefined ? existing.rrule : parsed.rrule,
  };
  const changed = Date.parse(next.starts_at) !== Date.parse(existing.starts_at)
    || Date.parse(next.ends_at) !== Date.parse(existing.ends_at)
    || next.all_day !== existing.all_day || next.timezone !== existing.timezone
    || next.rrule !== existing.rrule;
  const rows = changed ? planSchedule(next, existing) : null;
  return saveEventSchedule(userId, patch, rows, parsed.tagSlugs, parsed.publisher, existing);
}

export async function cancelOccurrence(
  userId: string,
  occurrenceId: string,
  scope: RecurrenceScope = "this",
) {
  const authorId = await authorIdForOccurrenceEditor(userId, occurrenceId);
  const { applyScopedCancel } = await import("./event-scope.js");
  return applyScopedCancel(authorId, occurrenceId, scope);
}

export async function listAgendaOccurrences(opts: {
  agendaId: string;
  from: string;
  to: string;
  jwt?: string;
}): Promise<OccurrenceDto[]> {
  // The agenda RPC derives its viewer from auth.uid() for user/anon sessions.
  const db = createUserClient(opts.jwt || env.SUPABASE_ANON_KEY);
  const { data, error } = await db.rpc("agenda_occurrences", {
    p_agenda_id: opts.agendaId,
    p_from: opts.from,
    p_to: opts.to,
  });

  if (error) throw new Error(error.message);
  return (data ?? []).map((row: Record<string, unknown>) => toOccurrenceDto(row));
}

export function mapEvent(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    authorId: String(row.author_id),
    agendaId: String(row.agenda_id),
    slug: String(row.slug),
    title: String(row.title),
    descriptionHtml: row.description_html ? String(row.description_html) : null,
    visibility: String(row.visibility),
    editorialStatus: String(row.editorial_status),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    allDay: Boolean(row.all_day),
    timezone: String(row.timezone),
    rrule: row.rrule ? String(row.rrule) : null,
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    allowContact: row.allow_contact !== false,
    contactInstagram: row.contact_instagram ? String(row.contact_instagram) : null,
    contactWhatsapp: row.contact_whatsapp ? String(row.contact_whatsapp) : null,
    contactEmail: row.contact_email ? String(row.contact_email) : null,
  };
}

export function mapOccurrence(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    eventId: String(row.event_id),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    allDay: Boolean(row.all_day),
    timezone: String(row.timezone),
    cancelled: Boolean(row.cancelled),
    isException: Boolean(row.is_exception),
  };
}
