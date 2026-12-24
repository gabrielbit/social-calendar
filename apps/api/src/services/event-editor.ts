import { PLATFORM_PUBLISHER_SLUG } from "@agenda/domain";
import { missingCatalogSchema } from "../lib/schema-compat.js";
import { createServiceClient } from "../lib/supabase.js";
import { isAdmin } from "./admin-access.js";

type Publisher = {
  id: string;
  name: string;
  slug: string;
  isPrivate: boolean;
  confirmed: true;
};

function notFound(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 404 });
}

/** El autor edita lo suyo. Un admin edita solo el catálogo del publicador de la app. */
export function canManageEvent(opts: {
  actorId: string;
  authorId: string;
  admin: boolean;
  publisherId: string | null;
}): boolean {
  if (opts.actorId === opts.authorId) return true;
  return opts.admin && Boolean(opts.publisherId) && opts.authorId === opts.publisherId;
}

export async function readPlatformPublisherId(): Promise<string | null> {
  const db = createServiceClient();
  const { data, error } = await db.from("app_settings").select("value").eq("key", "platform_publisher_id").maybeSingle();
  if (error) {
    if (missingCatalogSchema(error)) return null;
    throw new Error(error.message);
  }
  if (typeof data?.value === "string" && data.value) return data.value;

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("id")
    .eq("slug", PLATFORM_PUBLISHER_SLUG)
    .is("deleted_at", null)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  return profile?.id ?? null;
}

export async function publisherConfirmation(authorId: string): Promise<Publisher> {
  const { data, error } = await createServiceClient()
    .from("profiles")
    .select("id, display_name, slug, is_private")
    .eq("id", authorId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw notFound("Event not found");
  return {
    id: data.id as string,
    name: String(data.display_name),
    slug: String(data.slug),
    isPrivate: Boolean(data.is_private),
    confirmed: true,
  };
}

async function actorCanManage(actorId: string, authorId: string): Promise<boolean> {
  if (actorId === authorId) return true;
  const publisherId = await readPlatformPublisherId();
  if (!publisherId || authorId !== publisherId) return false;
  return isAdmin(actorId);
}

export async function authorIdForEventEditor(actorId: string, eventId: string): Promise<string> {
  const { data, error } = await createServiceClient()
    .from("events")
    .select("author_id")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw notFound("Event not found");
  const authorId = String(data.author_id);
  if (await actorCanManage(actorId, authorId)) return authorId;
  throw notFound("Event not found");
}

export async function authorIdForOccurrenceEditor(actorId: string, occurrenceId: string): Promise<string> {
  const { data, error } = await createServiceClient()
    .from("event_occurrences")
    .select("event_id, events!inner(author_id, deleted_at)")
    .eq("id", occurrenceId)
    .is("events.deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw notFound("Occurrence not found");
  const event = (Array.isArray(data.events) ? data.events[0] : data.events) as { author_id: string } | null;
  if (!event) throw notFound("Occurrence not found");
  const authorId = String(event.author_id);
  if (await actorCanManage(actorId, authorId)) return authorId;
  throw notFound("Occurrence not found");
}
