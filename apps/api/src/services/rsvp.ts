import { RsvpInputSchema, type RsvpInput } from "@agenda/domain";
import { createUserClient } from "../lib/supabase.js";

export async function upsertRsvp(userId: string, input: RsvpInput, jwt: string) {
  const db = createUserClient(jwt);
  const parsed = RsvpInputSchema.parse(input);
  const { error: actionError } = await db.rpc("set_plan_state", {
    p_id: parsed.occurrenceId,
    p_action: parsed.status,
  });
  if (actionError) throw Object.assign(new Error(actionError.message), {statusCode: 400});

  const { data, error } = await db
    .from("event_rsvps")
    .select("*")
    .eq("user_id", userId)
    .eq("occurrence_id", parsed.occurrenceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  return {
    id: String(data.id),
    occurrenceId: String(data.occurrence_id),
    userId: String(data.user_id),
    status: String(data.status),
    profileVisible: Boolean(data.profile_visible),
    ticketStatus: String(data.ticket_status),
    updatedAt: String(data.updated_at),
  };
}

export async function listUserRsvps(userId: string, jwt: string) {
  const db = createUserClient(jwt);

  const { data, error } = await db
    .from("event_rsvps")
    .select("*, event_occurrences(*, events(id, slug, title, cover_image_url))")
    .eq("user_id", userId)
    .eq("confirmed_privately", true)
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    id: String(row.id),
    status: String(row.status),
    profileVisible: Boolean(row.profile_visible),
    ticketStatus: String(row.ticket_status),
    occurrence: row.event_occurrences,
  }));
}
