import {
  AgentProviderSchema,
  CreateProfileSchema,
  type AgentProvider,
  type CreateProfileInput,
  SlugSchema,
  normalizeContactEmail,
  normalizeInstagramHandle,
  normalizeWhatsAppPhone,
} from "@agenda/domain";
import { z } from "zod";
import { createServiceClient, createUserClient } from "../lib/supabase.js";
import { toOwnerProfile, toPublicProfile, type OwnerProfileDto, type PublicProfileDto } from "../lib/mappers.js";
import { ownMediaUrl } from "./profile-avatar.js";

const UpdateProfileSchema = CreateProfileSchema.partial().extend({
  isPrivate: z.boolean().optional(),
  avatarUrl: z.string().url().nullable().optional(),
  coverUrl: z.string().url().nullable().optional(),
  bio: z.string().max(2000).nullable().optional(),
  publicLocation: z.string().max(200).nullable().optional(),
  birthdayMonth: z.number().int().min(1).max(12).nullable().optional(),
  birthdayDay: z.number().int().min(1).max(31).nullable().optional(),
  birthdayYear: z.number().int().min(1900).max(2100).nullable().optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

const UpdatePreferencesSchema = z.object({
  homeZone: z.string().max(120).nullable().optional(),
  homeLat: z.number().min(-90).max(90).nullable().optional(),
  homeLng: z.number().min(-180).max(180).nullable().optional(),
  searchRadiusKm: z.number().positive().max(500).optional(),
  preferredTags: z.array(SlugSchema).optional(),
  notifyEmail: z.boolean().optional(),
  notifyPush: z.boolean().optional(),
  notifyBirthdays: z.boolean().optional(),
  agentProvider: AgentProviderSchema.optional(),
});

export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesSchema>;

export type PreferencesDto = {
  homeZone: string | null;
  homeLat: number | null;
  homeLng: number | null;
  searchRadiusKm: number | null;
  preferredTags: string[];
  notifyEmail: boolean;
  notifyPush: boolean;
  notifyBirthdays: boolean;
  agentProvider: AgentProvider;
};

function invalidContact(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function parsedContactFields(input: {
  instagramHandle?: string | null;
  whatsappPhone?: string | null;
  contactEmail?: string | null;
  allowContact?: boolean;
}) {
  const fields: Record<string, unknown> = {};
  if (input.instagramHandle !== undefined) {
    const normalized = normalizeInstagramHandle(input.instagramHandle);
    if (input.instagramHandle?.trim() && !normalized) {
      throw invalidContact("Usuario de Instagram inválido");
    }
    fields.instagram_handle = normalized;
  }
  if (input.whatsappPhone !== undefined) {
    const normalized = normalizeWhatsAppPhone(input.whatsappPhone);
    if (input.whatsappPhone?.trim() && !normalized) {
      throw invalidContact("WhatsApp inválido. Usá código de país, por ejemplo +54 9 11…");
    }
    fields.whatsapp_phone = normalized;
  }
  if (input.contactEmail !== undefined) {
    const normalized = normalizeContactEmail(input.contactEmail);
    if (input.contactEmail?.trim() && !normalized) {
      throw invalidContact("Email de contacto inválido");
    }
    fields.contact_email = normalized;
  }
  if (input.allowContact !== undefined) fields.allow_contact = input.allowContact;
  return fields;
}

export async function ensureOnboarding(userId: string, input: CreateProfileInput): Promise<OwnerProfileDto> {
  const db = createServiceClient();
  const parsed = CreateProfileSchema.parse(input);

  const now = new Date().toISOString();
  const { data: existing } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();

  let profile = existing;
  if (!profile) {
    const { data: created, error: profileError } = await db
      .from("profiles")
      .insert({
        id: userId,
        slug: parsed.slug,
        display_name: parsed.displayName,
        profile_type: parsed.profileType,
        bio: parsed.bio ?? null,
        default_event_visibility: parsed.defaultEventVisibility,
        birthday_month: parsed.birthdayMonth ?? null,
        birthday_day: parsed.birthdayDay ?? null,
        birthday_year: parsed.birthdayYear ?? null,
        birthday_visibility: parsed.birthdayVisibility,
        ...parsedContactFields(parsed),
        onboarding_completed_at: now,
        updated_at: now,
      })
      .select("*")
      .single();

    if (profileError?.code === "23505") {
      throw Object.assign(new Error("Ese usuario ya está en uso"), { statusCode: 409 });
    }
    if (profileError || !created) {
      throw new Error(profileError?.message ?? "Failed to create profile");
    }
    profile = created;
  }

  // Los pasos siguientes son idempotentes: si un onboarding anterior quedó a mitad
  // de camino, la cuenta no puede quedarse sin agenda ni preferencias.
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

  return toOwnerProfile(profile);
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  const db = createServiceClient();
  const parsed = UpdateProfileSchema.parse(input);

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (parsed.isPrivate !== undefined) patch.is_private = parsed.isPrivate;
  if (parsed.displayName !== undefined) patch.display_name = parsed.displayName;
  if (parsed.slug !== undefined) {
    const { data: taken } = await db
      .from("profiles")
      .select("id")
      .eq("slug", parsed.slug)
      .neq("id", userId)
      .maybeSingle();
    if (taken) throw Object.assign(new Error("Ese usuario ya está en uso"), { statusCode: 409 });
    patch.slug = parsed.slug;
  }
  if (parsed.profileType !== undefined) patch.profile_type = parsed.profileType;
  if (parsed.bio !== undefined) patch.bio = parsed.bio;
  if (parsed.defaultEventVisibility !== undefined) patch.default_event_visibility = parsed.defaultEventVisibility;
  if (parsed.birthdayMonth !== undefined) patch.birthday_month = parsed.birthdayMonth;
  if (parsed.birthdayDay !== undefined) patch.birthday_day = parsed.birthdayDay;
  if (parsed.birthdayYear !== undefined) patch.birthday_year = parsed.birthdayYear;
  if (parsed.birthdayVisibility !== undefined) patch.birthday_visibility = parsed.birthdayVisibility;
  if (parsed.avatarUrl !== undefined) {
    if (parsed.avatarUrl && !ownMediaUrl(userId, parsed.avatarUrl)) {
      throw invalidContact("La foto tiene que estar subida a tu perfil");
    }
    patch.avatar_url = parsed.avatarUrl;
  }
  if (parsed.coverUrl !== undefined) patch.cover_url = parsed.coverUrl;
  if (parsed.publicLocation !== undefined) patch.public_location = parsed.publicLocation;
  Object.assign(patch, parsedContactFields(parsed));

  const { data, error } = await db.from("profiles").update(patch).eq("id", userId).select("*").single();
  if (error?.code === "23505") {
    throw Object.assign(new Error("Ese usuario ya está en uso"), { statusCode: 409 });
  }
  if (error || !data) throw new Error(error?.message ?? "Failed to update profile");

  return { ...toOwnerProfile(data), isPrivate: data.is_private };
}

export async function updatePreferences(
  userId: string,
  input: UpdatePreferencesInput,
): Promise<PreferencesDto> {
  const db = createServiceClient();
  const parsed = UpdatePreferencesSchema.parse(input);

  const patch: Record<string, unknown> = {
    user_id: userId,
    updated_at: new Date().toISOString(),
  };

  if (parsed.homeZone !== undefined) patch.home_zone = parsed.homeZone;
  if (parsed.homeLat !== undefined) patch.home_lat = parsed.homeLat;
  if (parsed.homeLng !== undefined) patch.home_lng = parsed.homeLng;
  if (parsed.searchRadiusKm !== undefined) patch.search_radius_km = parsed.searchRadiusKm;
  if (parsed.preferredTags !== undefined) patch.preferred_tags = parsed.preferredTags;
  if (parsed.notifyEmail !== undefined) patch.notify_email = parsed.notifyEmail;
  if (parsed.notifyPush !== undefined) patch.notify_push = parsed.notifyPush;
  if (parsed.notifyBirthdays !== undefined) patch.notify_birthdays = parsed.notifyBirthdays;
  if (parsed.agentProvider !== undefined) patch.agent_provider = parsed.agentProvider;

  const { data, error } = await db
    .from("user_preferences")
    .upsert(patch, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error || !data) throw new Error(error?.message ?? "Failed to update preferences");

  return {
    homeZone: data.home_zone ?? null,
    homeLat: data.home_lat ?? null,
    homeLng: data.home_lng ?? null,
    searchRadiusKm: data.search_radius_km === null ? null : Number(data.search_radius_km),
    preferredTags: data.preferred_tags ?? [],
    notifyEmail: data.notify_email,
    notifyPush: data.notify_push,
    notifyBirthdays: data.notify_birthdays,
    agentProvider: AgentProviderSchema.catch("openai").parse(data.agent_provider ?? "openai"),
  };
}

export async function getOwnerProfile(userId: string) {
  const db = createServiceClient();
  const { data, error } = await db.from("profiles").select("*").eq("id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { ...toOwnerProfile(data), isPrivate: data.is_private };
}

export async function getPublicProfile(
  slugInput: string,
  viewer?: { id: string; jwt: string },
): Promise<(PublicProfileDto & { isPrivate: boolean }) | null> {
  const slug = SlugSchema.parse(slugInput);
  // La vista se evalúa con auth.uid(); service_role sin JWT sólo ve identidad.
  const db = viewer ? createUserClient(viewer.jwt) : createServiceClient();

  const { data, error } = await db
    .from("profiles_public")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  if (viewer && viewer.id === data.id) return getOwnerProfile(viewer.id);
  return {
    ...toPublicProfile(data, { includeBirthday: true }),
    isPrivate: data.is_private,
  };
}
