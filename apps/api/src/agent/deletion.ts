import { createServiceClient } from "../lib/supabase.js";
import { cancelOccurrence, type RecurrenceScope } from "../services/events.js";
import { httpError } from "./access.js";

export type DeleteOutcome = "deleted" | "cancelled";

type OwnOccurrence = {
  occurrenceId: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  cancelled: boolean;
};

/** Solo lo propio, también para un admin: el catálogo se edita desde sus pantallas. */
export async function loadOwnOccurrence(userId: string, occurrenceId: string): Promise<OwnOccurrence> {
  const { data, error } = await createServiceClient()
    .from("event_occurrences")
    .select("id, starts_at, ends_at, all_day, timezone, cancelled, events!inner(id, title, rrule, author_id, deleted_at, editorial_status)")
    .eq("id", occurrenceId)
    .eq("events.author_id", userId)
    .is("events.deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const event = (Array.isArray(data?.events) ? data?.events[0] : data?.events) as
    | { id: string; title: string; rrule: string | null; editorial_status: string }
    | undefined;
  if (!data || !event) throw httpError(404, "Ese evento no existe o no es tuyo");
  return {
    occurrenceId: String(data.id),
    eventId: event.id,
    title: event.title,
    startsAt: String(data.starts_at),
    endsAt: String(data.ends_at),
    allDay: Boolean(data.all_day),
    timezone: String(data.timezone),
    rrule: event.rrule,
    cancelled: Boolean(data.cancelled) || event.editorial_status === "cancelled",
  };
}

/** Alguien más guardó el plan, va, lo difundió o lo tiene en un grupo. */
export async function othersInvolved(userId: string, eventId: string): Promise<boolean> {
  const db = createServiceClient();
  const join = "occurrence_id, event_occurrences!inner(event_id)";
  const checks = await Promise.all([
    db.from("plan_saves").select(join).eq("event_occurrences.event_id", eventId).neq("user_id", userId).limit(1),
    db.from("plan_reposts").select(join).eq("event_occurrences.event_id", eventId).neq("user_id", userId).limit(1),
    db.from("event_rsvps").select(join).eq("event_occurrences.event_id", eventId).neq("user_id", userId)
      .eq("status", "going").limit(1),
    db.from("group_plans").select(join).eq("event_occurrences.event_id", eventId).limit(1),
  ]);
  for (const { error } of checks) if (error) throw new Error(error.message);
  return checks.some(({ data }) => (data?.length ?? 0) > 0);
}

/** Con gente adentro se cancela, para que se entere. Una fecha suelta de una serie siempre se cancela. */
export async function deleteOutcome(
  userId: string,
  occurrence: OwnOccurrence,
  scope: RecurrenceScope,
): Promise<DeleteOutcome> {
  if (occurrence.rrule && scope !== "all") return "cancelled";
  return (await othersInvolved(userId, occurrence.eventId)) ? "cancelled" : "deleted";
}

export async function proposeDelete(input: {
  userId: string;
  threadId: string;
  occurrenceId: string;
  scope?: RecurrenceScope;
}) {
  const occurrence = await loadOwnOccurrence(input.userId, input.occurrenceId);
  if (occurrence.cancelled) throw httpError(400, "Ese evento ya está cancelado");
  if (occurrence.rrule && !input.scope) {
    throw httpError(400, "El evento se repite. Preguntá si es esta fecha (this), esta y las siguientes (following) o todas (all).");
  }
  const scope: RecurrenceScope = occurrence.rrule ? (input.scope ?? "this") : "all";
  const outcome = await deleteOutcome(input.userId, occurrence, scope);
  const { data, error } = await createServiceClient()
    .from("agent_pending_actions")
    .insert({
      user_id: input.userId,
      thread_id: input.threadId,
      event_id: occurrence.eventId,
      occurrence_id: occurrence.occurrenceId,
      scope,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo preparar el borrado");
  return { actionId: String(data.id), occurrence, scope, outcome };
}

export async function confirmDelete(userId: string, actionId: string) {
  const db = createServiceClient();
  // El update condicional reclama la acción: dos toques no la ejecutan dos veces.
  const { data: action, error } = await db
    .from("agent_pending_actions")
    .update({ status: "running" })
    .eq("id", actionId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .select("id, thread_id, occurrence_id, scope")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!action) throw httpError(409, "Este pedido ya se resolvió o venció. Volvé a pedirlo en el chat.");

  try {
    const scope = action.scope as RecurrenceScope;
    const occurrence = await loadOwnOccurrence(userId, String(action.occurrence_id));
    const outcome = await deleteOutcome(userId, occurrence, scope);
    if (outcome === "deleted") {
      const now = new Date().toISOString();
      const { error: deleteError } = await db
        .from("events")
        .update({ deleted_at: now, updated_at: now })
        .eq("id", occurrence.eventId)
        .eq("author_id", userId)
        .is("deleted_at", null);
      if (deleteError) throw new Error(deleteError.message);
    } else {
      await cancelOccurrence(userId, occurrence.occurrenceId, scope);
    }
    const { error: doneError } = await db
      .from("agent_pending_actions")
      .update({ status: "done", outcome })
      .eq("id", actionId);
    if (doneError) console.error("[agent] no se pudo cerrar la acción:", doneError.message);
    return { threadId: String(action.thread_id), title: occurrence.title, scope, outcome };
  } catch (failure) {
    await db.from("agent_pending_actions").update({ status: "pending" }).eq("id", actionId);
    throw failure;
  }
}

export async function dismissDelete(userId: string, actionId: string) {
  const { data, error } = await createServiceClient()
    .from("agent_pending_actions")
    .update({ status: "dismissed" })
    .eq("id", actionId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw httpError(409, "Este pedido ya se resolvió.");
}
