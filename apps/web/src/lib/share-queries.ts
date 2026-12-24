import "server-only";
import { cache } from "react";
import { UUID } from "@/lib/auth-return";
import { missingVenueSchema } from "@/lib/schema-compat";
import { anonymousReader } from "@/lib/profile-queries";
import { appOgImage, eventOgImage, profileOgImage, venueOgImage } from "@/lib/og-card";
import { readVenueBySlug } from "@/lib/venue-queries";
import {
  eventShareImageUrl,
  isAllowedShareImageUrl,
  mediaStoragePath,
  type EventShareSource,
  type ProfileShareSource,
} from "@/lib/share-preview";

const OG_IMAGE_TYPES = /^image\/(jpeg|png|gif|webp)$/i;
const MAX_SHARE_IMAGE_BYTES = 4 * 1024 * 1024;

export type ProfileShareRecord = ProfileShareSource & {
  avatar_url: string | null;
};

export const readShareProfile = cache(async (slug: string): Promise<ProfileShareRecord | null> => {
  const db = anonymousReader();
  const { data, error } = await db
    .from("profiles_public")
    .select("display_name,slug,bio,public_location,profile_type,is_private,avatar_url")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return data as ProfileShareRecord | null;
});

export const readShareOccurrence = cache(async (occurrenceId: string): Promise<EventShareSource | null> => {
  if (!UUID.test(occurrenceId)) return null;
  const db = anonymousReader();
  const read = (venueFields: string) =>
    db
      .from("event_occurrences")
      .select(
        `
      id, starts_at, ends_at, all_day, timezone, cancelled,
      event:events (
        title, description_html, location_mode, is_free, price_label,
        cover_image_url, gallery_urls,
        author:profiles!events_author_id_fkey ( display_name, avatar_url ),
        venue:venues ( ${venueFields} )
      )
    `,
      )
      .eq("id", occurrenceId)
      .maybeSingle();
  let { data, error } = await read("name, address, zone, city, avatar_url");
  if (error && missingVenueSchema(error)) ({ data, error } = await read("name, address, zone, city"));
  if (error) throw error;
  const raw = data as unknown as Record<string, unknown> | null;
  if (!raw?.event) return null;

  const nestedEvent = Array.isArray(raw.event) ? raw.event[0] : raw.event;
  if (!nestedEvent || typeof nestedEvent !== "object") return null;
  const eventRaw = nestedEvent as Record<string, unknown>;
  const authorRaw = eventRaw.author;
  const venueRaw = eventRaw.venue;

  return {
    starts_at: String(raw.starts_at),
    ends_at: String(raw.ends_at),
    all_day: Boolean(raw.all_day),
    timezone: String(raw.timezone),
    cancelled: Boolean(raw.cancelled),
    event: {
      title: String(eventRaw.title ?? ""),
      description_html: (eventRaw.description_html as string | null) ?? null,
      location_mode: String(eventRaw.location_mode ?? "in_person"),
      is_free: Boolean(eventRaw.is_free),
      price_label: (eventRaw.price_label as string | null) ?? null,
      cover_image_url: (eventRaw.cover_image_url as string | null) ?? null,
      gallery_urls: Array.isArray(eventRaw.gallery_urls) ? (eventRaw.gallery_urls as string[]) : [],
      author: ((Array.isArray(authorRaw) ? authorRaw[0] : authorRaw) as EventShareSource["event"]["author"]) ?? null,
      venue: ((Array.isArray(venueRaw) ? venueRaw[0] : venueRaw) as EventShareSource["event"]["venue"]) ?? null,
    },
  };
});

export async function loadShareImage(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  const storagePath = mediaStoragePath(url);
  if (storagePath) return loadStorageImage(storagePath);
  if (!isAllowedShareImageUrl(url)) return null;
  return loadRemoteImage(url);
}

export async function loadEventShareImage(occurrence: EventShareSource): Promise<string | null> {
  return loadShareImage(eventShareImageUrl(occurrence));
}

export async function renderProfileShareImage(slug: string) {
  try {
    const profile = await readShareProfile(slug);
    if (!profile) return appOgImage();
    return profileOgImage(profile, await loadShareImage(profile.avatar_url));
  } catch {
    return appOgImage();
  }
}

export async function renderVenueShareImage(slug: string) {
  try {
    const venue = await readVenueBySlug(slug);
    if (!venue) return appOgImage();
    const image = (await loadShareImage(venue.cover_url)) ?? (await loadShareImage(venue.avatar_url));
    return venueOgImage(venue, image);
  } catch {
    return appOgImage();
  }
}

export async function renderEventShareImage(occurrenceId: string) {
  try {
    const occurrence = await readShareOccurrence(occurrenceId);
    if (!occurrence) return appOgImage();
    return eventOgImage(occurrence, await loadEventShareImage(occurrence));
  } catch {
    return appOgImage();
  }
}

async function loadStorageImage(path: string): Promise<string | null> {
  const db = anonymousReader();
  const { data, error } = await db.storage.from("media").download(path);
  if (error || !data || !OG_IMAGE_TYPES.test(data.type) || data.size > MAX_SHARE_IMAGE_BYTES) {
    return null;
  }
  return blobToDataUrl(data);
}

async function loadRemoteImage(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { redirect: "error", cache: "force-cache" });
    if (!response.ok) return null;
    const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    if (!OG_IMAGE_TYPES.test(type)) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_SHARE_IMAGE_BYTES) return null;
    return `data:${type};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = Buffer.from(await blob.arrayBuffer());
  return `data:${blob.type};base64,${buffer.toString("base64")}`;
}
