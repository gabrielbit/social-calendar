import {
  occurrenceSlot,
  parseRruleParts,
  recurrenceIncludesInstant,
  remainingSeriesRrule,
  seriesSlotsBefore,
  truncateRruleBefore,
} from "@agenda/domain";
import { randomUUID } from "node:crypto";
import { createServiceClient } from "../lib/supabase.js";
import { planSchedule } from "./event-schedule.js";
import {
  mapOccurrence,
  saveEventSchedule,
  updateEventSeries,
  type RecurrenceScope,
  type UpdateEventInput,
} from "./events.js";

type EventRow = Record<string, unknown> & {
  id: string;
  author_id: string;
  agenda_id: string;
  slug: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  rrule: string | null;
  updated_at: string;
  editorial_status: string;
};

type OccurrenceRow = {
  id: string;
  event_id: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  cancelled: boolean;
  is_exception: boolean;
  original_starts_at: string | null;
  series_starts_at: string | null;
};

const EVENT_CLONE_COLUMNS = [
  "author_id",
  "agenda_id",
  "title",
  "description_html",
  "visibility",
  "editorial_status",
  "starts_at",
  "ends_at",
  "all_day",
  "timezone",
  "rrule",
  "location_mode",
  "venue_id",
  "online_url",
  "site_url",
  "tickets_url",
  "is_free",
  "price_label",
  "ticket_deadline_at",
  "contact_type",
  "contact_value",
  "allow_contact",
  "contact_instagram",
  "contact_whatsapp",
  "contact_email",
  "capacity",
  "language",
  "age_restriction",
  "accessibility_notes",
  "cover_image_url",
  "gallery_urls",
  "linked_birthday",
] as const;

function slotTime(row: OccurrenceRow): number {
  return Date.parse(occurrenceSlot(row));
}

function seriesDurationMs(event: EventRow): number {
  return Math.max(0, Date.parse(event.ends_at) - Date.parse(event.starts_at));
}

function remainingCount(event: EventRow, slot: Date): number | null {
  const parts = parseRruleParts(event.rrule);
  if (!parts.count || !event.rrule) return null;
  const horizon = new Date(Math.max(Date.now(), Date.parse(event.starts_at)));
  horizon.setUTCFullYear(horizon.getUTCFullYear() + 2);
  const previous = seriesSlotsBefore(
    new Date(event.starts_at),
    new Date(event.ends_at),
    event.rrule,
    slot,
    horizon,
  );
  return Math.max(1, parts.count - previous);
}

function followingRrule(original: string | null, formRrule: string | null | undefined, remaining: number | null) {
  const next = formRrule === undefined ? original : formRrule;
  if (!next) return null;
  const originalParts = parseRruleParts(original);
  const formParts = parseRruleParts(next);
  if (originalParts.count && formParts.count === originalParts.count) {
    return remainingSeriesRrule(next, remaining);
  }
  return next;
}

async function loadOwnedOccurrence(userId: string, occurrenceId: string, eventId?: string) {
  const db = createServiceClient();
  const { data, error } = await db
    .from("event_occurrences")
    .select("*, events!inner(*)")
    .eq("id", occurrenceId)
    .eq("events.author_id", userId)
    .is("events.deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Occurrence not found");
  const event = (Array.isArray(data.events) ? data.events[0] : data.events) as EventRow;
  if (eventId && event.id !== eventId) throw new Error("Occurrence not found");
  const occurrence = data as OccurrenceRow & { events?: unknown };
  return { event, occurrence };
}

async function listEventOccurrences(eventId: string): Promise<OccurrenceRow[]> {
  const { data, error } = await createServiceClient()
    .from("event_occurrences")
    .select("id, event_id, starts_at, ends_at, all_day, timezone, cancelled, is_exception, original_starts_at, series_starts_at")
    .eq("event_id", eventId)
    .order("starts_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as OccurrenceRow[];
}

async function cloneEvent(
  event: EventRow,
  overrides: { starts_at: string; ends_at: string; rrule: string | null },
): Promise<EventRow> {
  const db = createServiceClient();
  const row: Record<string, unknown> = {};
  for (const column of EVENT_CLONE_COLUMNS) row[column] = event[column];
  row.slug = `${String(event.slug).slice(0, 54).replace(/-$/, "")}-${randomUUID().slice(0, 8)}`;
  row.starts_at = overrides.starts_at;
  row.ends_at = overrides.ends_at;
  row.rrule = overrides.rrule;

  const { data, error } = await db.from("events").insert(row).select("*").single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo separar esta fecha");

  const { data: tags, error: tagsError } = await db.from("event_tags").select("tag_id").eq("event_id", event.id);
  if (tagsError) throw new Error(tagsError.message);
  if (tags?.length) {
    const { error: copyError } = await db
      .from("event_tags")
      .insert(tags.map((tag) => ({ event_id: data.id, tag_id: tag.tag_id })));
    if (copyError) throw new Error(copyError.message);
  }
  return data as EventRow;
}

async function moveOccurrences(ids: string[], eventId: string) {
  if (!ids.length) return;
  const { error } = await createServiceClient().from("event_occurrences").update({ event_id: eventId }).in("id", ids);
  if (error) throw new Error(error.message);
}

async function truncateSeries(userId: string, event: EventRow, slot: Date) {
  if (!event.rrule) return;
  const rrule = truncateRruleBefore(event.rrule, slot);
  const next = {
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    all_day: event.all_day,
    timezone: event.timezone,
    rrule,
  };
  const rows = planSchedule(next, {
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    all_day: event.all_day,
    timezone: event.timezone,
    rrule: event.rrule,
  });
  await saveEventSchedule(userId, { rrule }, rows, undefined, undefined, event);
}

async function insertCancelledStub(event: EventRow, occurrence: OccurrenceRow) {
  const slot = occurrenceSlot(occurrence);
  const duration = Math.max(0, Date.parse(occurrence.ends_at) - Date.parse(occurrence.starts_at)) || seriesDurationMs(event);
  const { error } = await createServiceClient().from("event_occurrences").insert({
    event_id: event.id,
    starts_at: slot,
    ends_at: new Date(Date.parse(slot) + duration).toISOString(),
    all_day: occurrence.all_day,
    timezone: occurrence.timezone,
    cancelled: true,
    is_exception: true,
    original_starts_at: slot,
    series_starts_at: slot,
  });
  if (error) throw new Error(error.message);
}

async function loadResult(eventId: string, occurrenceId: string) {
  const db = createServiceClient();
  const [{ data: event, error: eventError }, { data: occurrences, error: occError }] = await Promise.all([
    db.from("events").select("*").eq("id", eventId).single(),
    db.from("event_occurrences").select("*").eq("event_id", eventId).order("starts_at"),
  ]);
  if (eventError || !event) throw new Error(eventError?.message ?? "Event not found");
  if (occError) throw new Error(occError.message);
  const mapped = (occurrences ?? []).map((row) => mapOccurrence(row as Record<string, unknown>));
  mapped.sort((a, b) => Number(b.id === occurrenceId) - Number(a.id === occurrenceId));
  return {
    event: {
      id: String(event.id),
      authorId: String(event.author_id),
      agendaId: String(event.agenda_id),
      slug: String(event.slug),
      title: String(event.title),
      descriptionHtml: event.description_html ? String(event.description_html) : null,
      visibility: String(event.visibility),
      editorialStatus: String(event.editorial_status),
      startsAt: String(event.starts_at),
      endsAt: String(event.ends_at),
      allDay: Boolean(event.all_day),
      timezone: String(event.timezone),
      rrule: event.rrule ? String(event.rrule) : null,
      coverImageUrl: event.cover_image_url ? String(event.cover_image_url) : null,
      allowContact: event.allow_contact !== false,
      contactInstagram: event.contact_instagram ? String(event.contact_instagram) : null,
      contactWhatsapp: event.contact_whatsapp ? String(event.contact_whatsapp) : null,
      contactEmail: event.contact_email ? String(event.contact_email) : null,
    },
    occurrences: mapped,
  };
}

function stripScope(input: UpdateEventInput): UpdateEventInput {
  const { occurrenceId: _occurrenceId, scope: _scope, ...rest } = input;
  return rest;
}

export async function applyScopedEventUpdate(userId: string, eventId: string, input: UpdateEventInput) {
  const occurrenceId = input.occurrenceId;
  const scope = input.scope;
  if (!occurrenceId) return updateEventSeries(userId, eventId, stripScope(input));

  const { event, occurrence } = await loadOwnedOccurrence(userId, occurrenceId, eventId);
  if (!event.rrule) {
    return updateEventSeries(userId, eventId, stripScope(input));
  }
  if (!scope) {
    throw Object.assign(new Error("Elegí si el cambio es solo de esta fecha, de esta y las siguientes, o de todas."), {
      statusCode: 400,
    });
  }

  const payload = stripScope(input);
  if (scope === "all") return applyAll(userId, event, occurrence, payload);
  if (scope === "this") return applyThis(userId, event, occurrence, payload);

  const occurrences = await listEventOccurrences(event.id);
  const thisSlot = slotTime(occurrence);
  const hasEarlier = occurrences.some((row) => slotTime(row) < thisSlot);
  const nextRrule = payload.rrule === undefined ? event.rrule : payload.rrule;
  // Si el nuevo cierre deja afuera esta fecha, partir la serie armaría una regla sin ocurrencias.
  if (!hasEarlier || (nextRrule && !recurrenceIncludesInstant(nextRrule, new Date(thisSlot)))) {
    return applyAll(userId, event, occurrence, payload);
  }
  return applyFollowing(userId, event, occurrence, occurrences, payload);
}

async function applyAll(
  userId: string,
  event: EventRow,
  occurrence: OccurrenceRow,
  payload: UpdateEventInput,
) {
  const startDelta = payload.startsAt ? Date.parse(payload.startsAt) - Date.parse(occurrence.starts_at) : 0;
  const endDelta = payload.endsAt ? Date.parse(payload.endsAt) - Date.parse(occurrence.ends_at) : startDelta;
  await updateEventSeries(userId, event.id, {
    ...payload,
    startsAt: new Date(Date.parse(event.starts_at) + startDelta).toISOString(),
    endsAt: new Date(Date.parse(event.ends_at) + endDelta).toISOString(),
  });

  await syncOccurrenceTimes(occurrence.id, payload);
  return loadResult(event.id, occurrence.id);
}

async function applyThis(
  userId: string,
  event: EventRow,
  occurrence: OccurrenceRow,
  payload: UpdateEventInput,
) {
  const clone = await cloneEvent(event, {
    starts_at: occurrence.starts_at,
    ends_at: occurrence.ends_at,
    rrule: null,
  });
  await moveOccurrences([occurrence.id], clone.id);
  await insertCancelledStub(event, occurrence);
  await updateEventSeries(userId, clone.id, {
    ...payload,
    rrule: null,
    startsAt: payload.startsAt ?? occurrence.starts_at,
    endsAt: payload.endsAt ?? occurrence.ends_at,
  });
  await syncOccurrenceTimes(occurrence.id, payload);
  return loadResult(clone.id, occurrence.id);
}

async function applyFollowing(
  userId: string,
  event: EventRow,
  occurrence: OccurrenceRow,
  occurrences: OccurrenceRow[],
  payload: UpdateEventInput,
) {
  const slot = new Date(occurrenceSlot(occurrence));
  const remaining = remainingCount(event, slot);
  const cloneStart = occurrenceSlot(occurrence);
  const clone = await cloneEvent(event, {
    starts_at: cloneStart,
    ends_at: new Date(Date.parse(cloneStart) + seriesDurationMs(event)).toISOString(),
    rrule: remainingSeriesRrule(event.rrule ?? "", remaining),
  });
  const moving = occurrences.filter((row) => slotTime(row) >= slot.getTime()).map((row) => row.id);
  await moveOccurrences(moving, clone.id);
  const { data: fresh, error } = await createServiceClient()
    .from("events")
    .select("*")
    .eq("id", event.id)
    .single();
  if (error || !fresh) throw new Error(error?.message ?? "Event not found");
  await truncateSeries(userId, fresh as EventRow, slot);
  await updateEventSeries(userId, clone.id, {
    ...payload,
    rrule: followingRrule(event.rrule, payload.rrule, remaining),
    startsAt: payload.startsAt ?? occurrence.starts_at,
    endsAt: payload.endsAt ?? occurrence.ends_at,
  });
  await syncOccurrenceTimes(occurrence.id, payload);
  return loadResult(clone.id, occurrence.id);
}

async function syncOccurrenceTimes(occurrenceId: string, payload: UpdateEventInput) {
  if (!payload.startsAt && !payload.endsAt && payload.allDay === undefined && payload.timezone === undefined) {
    return;
  }
  const patch: Record<string, unknown> = {};
  if (payload.startsAt) patch.starts_at = payload.startsAt;
  if (payload.endsAt) patch.ends_at = payload.endsAt;
  if (payload.allDay !== undefined) patch.all_day = payload.allDay;
  if (payload.timezone) patch.timezone = payload.timezone;
  const { error } = await createServiceClient().from("event_occurrences").update(patch).eq("id", occurrenceId);
  if (error) throw new Error(error.message);
}

export async function applyScopedCancel(userId: string, occurrenceId: string, scope: RecurrenceScope) {
  const { event, occurrence } = await loadOwnedOccurrence(userId, occurrenceId);
  if (!event.rrule || scope === "this") {
    const { data, error } = await createServiceClient()
      .from("event_occurrences")
      .update({ cancelled: true })
      .eq("id", occurrence.id)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message ?? "Failed to cancel occurrence");
    return mapOccurrence(data);
  }

  if (scope === "all") {
    await updateEventSeries(userId, event.id, { editorialStatus: "cancelled" });
    const { data, error } = await createServiceClient()
      .from("event_occurrences")
      .select("*")
      .eq("id", occurrence.id)
      .single();
    if (error || !data) throw new Error(error?.message ?? "Failed to cancel occurrence");
    return mapOccurrence(data);
  }

  const occurrences = await listEventOccurrences(event.id);
  const thisSlot = slotTime(occurrence);
  const hasEarlier = occurrences.some((row) => slotTime(row) < thisSlot);
  if (!hasEarlier) {
    return applyScopedCancel(userId, occurrenceId, "all");
  }

  const ids = occurrences.filter((row) => slotTime(row) >= thisSlot).map((row) => row.id);
  const { error } = await createServiceClient().from("event_occurrences").update({ cancelled: true }).in("id", ids);
  if (error) throw new Error(error.message);
  const { data: fresh, error: eventError } = await createServiceClient()
    .from("events")
    .select("*")
    .eq("id", event.id)
    .single();
  if (eventError || !fresh) throw new Error(eventError?.message ?? "Event not found");
  await truncateSeries(userId, fresh as EventRow, new Date(thisSlot));
  const { data, error: occError } = await createServiceClient()
    .from("event_occurrences")
    .select("*")
    .eq("id", occurrence.id)
    .single();
  if (occError || !data) throw new Error(occError?.message ?? "Failed to cancel occurrence");
  return mapOccurrence(data);
}
