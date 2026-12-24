import {
  CATALOG_SOURCE_AUTHOR_SLUG,
  PLATFORM_PUBLISHER_EMAIL,
  PLATFORM_PUBLISHER_NAME,
  PLATFORM_PUBLISHER_SLUG,
} from "@agenda/domain";
import { randomBytes } from "node:crypto";
import { catalogSchemaError, missingCatalogSchema } from "../lib/schema-compat.js";
import { createServiceClient } from "../lib/supabase.js";

export type PlatformPublisher = {
  id: string;
  name: string;
  slug: string;
  isPrivate: false;
  agendaId: string;
};

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

async function setting(key: string): Promise<unknown> {
  const { data, error } = await createServiceClient()
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) {
    if (missingCatalogSchema(error)) throw catalogSchemaError(error);
    throw new Error(error.message);
  }
  return data?.value ?? null;
}

async function saveSetting(key: string, value: unknown): Promise<void> {
  const { error } = await createServiceClient()
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) {
    if (missingCatalogSchema(error)) throw catalogSchemaError(error);
    throw new Error(error.message);
  }
}

async function findAuthUserId(email: string): Promise<string | null> {
  const db = createServiceClient();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found) return found.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function ensureAuthUser(): Promise<string> {
  const db = createServiceClient();
  const existing = await findAuthUserId(PLATFORM_PUBLISHER_EMAIL);
  if (existing) return existing;

  const { data, error } = await db.auth.admin.createUser({
    email: PLATFORM_PUBLISHER_EMAIL,
    password: randomBytes(24).toString("base64url"),
    email_confirm: true,
    user_metadata: { system: "catalog-publisher" },
  });
  if (data.user) return data.user.id;
  if (error && /already|registered|exists/i.test(error.message)) {
    const retry = await findAuthUserId(PLATFORM_PUBLISHER_EMAIL);
    if (retry) return retry;
  }
  throw new Error(error?.message ?? "No se pudo crear el publicador de la app");
}

export async function ensurePlatformPublisher(): Promise<PlatformPublisher> {
  const db = createServiceClient();
  const userId = await ensureAuthUser();
  const now = new Date().toISOString();

  const { data: current } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (!current) {
    const { error } = await db.from("profiles").insert({
      id: userId,
      slug: PLATFORM_PUBLISHER_SLUG,
      display_name: PLATFORM_PUBLISHER_NAME,
      profile_type: "organization",
      bio: "Agenda pública de lugares y planes.",
      is_private: false,
      default_event_visibility: "public",
      allow_contact: false,
      onboarding_completed_at: now,
      updated_at: now,
    });
    if (error) throw new Error(error.message);
  } else if (current.display_name !== PLATFORM_PUBLISHER_NAME || current.is_private) {
    const { error } = await db
      .from("profiles")
      .update({
        display_name: PLATFORM_PUBLISHER_NAME,
        is_private: false,
        profile_type: "organization",
        updated_at: now,
      })
      .eq("id", userId);
    if (error) throw new Error(error.message);
  }

  const { error: agendaError } = await db.from("agendas").upsert(
    {
      owner_id: userId,
      slug: "principal",
      title: "Agenda principal",
      is_primary: true,
    },
    { onConflict: "owner_id,slug" },
  );
  if (agendaError) throw new Error(agendaError.message);

  const { error: prefsError } = await db
    .from("user_preferences")
    .upsert({ user_id: userId }, { onConflict: "user_id" });
  if (prefsError) throw new Error(prefsError.message);

  const { data: agenda, error: agendaReadError } = await db
    .from("agendas")
    .select("id")
    .eq("owner_id", userId)
    .eq("is_primary", true)
    .single();
  if (agendaReadError || !agenda) throw new Error(agendaReadError?.message ?? "Agenda del publicador no encontrada");

  await saveSetting("platform_publisher_id", userId);
  return {
    id: userId,
    name: PLATFORM_PUBLISHER_NAME,
    slug: PLATFORM_PUBLISHER_SLUG,
    isPrivate: false,
    agendaId: agenda.id,
  };
}

export async function catalogSourceSlugs(): Promise<string[]> {
  const value = await setting("catalog_source_slugs");
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.length > 0 ? value : [CATALOG_SOURCE_AUTHOR_SLUG];
  }
  return [CATALOG_SOURCE_AUTHOR_SLUG];
}

export async function setCatalogSourceSlugs(slugs: string[]): Promise<string[]> {
  const unique = [...new Set(slugs.map((slug) => slug.trim().toLowerCase()).filter(Boolean))];
  if (unique.length === 0) throw httpError(400, "Indicá al menos un perfil de origen");
  await saveSetting("catalog_source_slugs", unique);
  return unique;
}

export async function catalogMinConfidence(): Promise<number> {
  const value = await setting("catalog_min_confidence");
  return typeof value === "number" && value > 0 && value <= 1 ? value : 0.7;
}

export async function setCatalogMinConfidence(value: number): Promise<number> {
  if (!(value > 0 && value <= 1)) throw httpError(400, "La confianza mínima tiene que estar entre 0 y 1");
  await saveSetting("catalog_min_confidence", value);
  return value;
}

export async function reassignCatalogFromSources(publisherId: string): Promise<{ moved: number; slugs: string[] }> {
  const db = createServiceClient();
  const slugs = await catalogSourceSlugs();
  let moved = 0;
  for (const slug of slugs) {
    const { data, error } = await db.rpc("reassign_catalog_events", {
      p_from_slug: slug,
      p_publisher_id: publisherId,
    });
    if (error) throw new Error(error.message);
    moved += Number(data ?? 0);
  }
  await saveSetting("catalog_reassigned_at", new Date().toISOString());
  await saveSetting("catalog_reassigned_count", moved);
  return { moved, slugs };
}
