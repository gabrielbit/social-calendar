import { APP_NAME, APP_TAGLINE, mapAddress, venueTypeLabel } from "@agenda/domain";
import { formatEventClock, formatEventDate } from "./dates";
import { profileTypeLabel } from "./labels";

export { APP_NAME, APP_TAGLINE };

const MEDIA_MARKERS = [
  "/storage/v1/object/public/media/",
  "/storage/v1/object/authenticated/media/",
  "/storage/v1/object/sign/media/",
];

const ALLOWED_IMAGE_HOSTS = [
  /(^|\.)supabase\.co$/i,
  /^images\.unsplash\.com$/i,
  /(^|\.)googleusercontent\.com$/i,
];

export type SharePreview = {
  title: string;
  description: string;
};

export type ProfileShareSource = {
  display_name: string;
  slug: string;
  bio: string | null;
  public_location: string | null;
  profile_type: string;
  is_private: boolean;
};

export type EventShareSource = {
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  cancelled: boolean;
  event: {
    title: string;
    description_html: string | null;
    location_mode: string;
    is_free: boolean;
    price_label: string | null;
    cover_image_url: string | null;
    gallery_urls?: string[] | null;
    author?: {
      display_name: string;
      avatar_url: string | null;
    } | null;
    venue?: {
      name: string | null;
      address?: string | null;
      zone: string | null;
      city: string | null;
      avatar_url?: string | null;
    } | null;
  };
};

export function appSharePreview(): SharePreview {
  return { title: APP_NAME, description: APP_TAGLINE };
}

export function profileSharePreview(profile: ProfileShareSource): SharePreview {
  if (profile.is_private) {
    return {
      title: profile.display_name,
      description: "Perfil privado. Solicitá seguirlo para ver sus planes.",
    };
  }

  const bits = [
    clip(profile.bio, 140) ?? `Planes que comparte ${profile.display_name}`,
    profile.public_location,
    profile.profile_type !== "person" ? profileTypeLabel(profile.profile_type) : null,
  ].filter((part): part is string => Boolean(part));

  return {
    title: profile.display_name,
    description: bits.join(" · "),
  };
}

export type VenueShareSource = {
  name: string;
  bio: string | null;
  address: string | null;
  zone: string | null;
  city: string | null;
  venue_type?: string | null;
};

export function venueAddress(venue: Pick<VenueShareSource, "address" | "zone" | "city">): string | null {
  return mapAddress({ address: venue.address, zone: venue.zone, city: venue.city }) || null;
}

export function venueSharePreview(venue: VenueShareSource): SharePreview {
  const facts = [venueTypeLabel(venue.venue_type), venueAddress(venue)].filter(Boolean);
  return {
    title: venue.name,
    description: [clip(venue.bio, 140) ?? `Próximos eventos en ${venue.name}`, ...facts].join(" · "),
  };
}

export function eventSharePreview(occurrence: EventShareSource): SharePreview {
  const { event } = occurrence;
  const facts = [
    occurrence.cancelled ? "Cancelado" : null,
    eventWhenLabel(occurrence),
    eventPlaceLabel(occurrence),
    event.is_free ? "Gratis" : event.price_label,
    event.author?.display_name ? `de ${event.author.display_name}` : null,
  ].filter((part): part is string => Boolean(part));

  return {
    title: event.title,
    description: facts.join(" · "),
  };
}

export function eventWhenLabel(occurrence: Pick<EventShareSource, "starts_at" | "all_day" | "timezone">): string {
  const date = capitalize(formatEventDate(occurrence.starts_at, occurrence.timezone, occurrence.all_day));
  if (occurrence.all_day) return `${date} · Todo el día`;
  return `${date} · ${formatEventClock(occurrence.starts_at, occurrence.timezone)}`;
}

export function eventPlaceLabel(occurrence: EventShareSource): string | null {
  if (occurrence.event.location_mode === "online") return "Online";
  const venue = occurrence.event.venue;
  const parts = [venue?.name, venue?.zone, venue?.city]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  const unique = [...new Set(parts)];
  if (unique.length > 0) return unique.join(" · ");
  if (occurrence.event.location_mode === "hybrid") return "Presencial u online";
  return null;
}

export function eventShareImageUrl(occurrence: EventShareSource): string | null {
  return (
    occurrence.event.cover_image_url ||
    occurrence.event.gallery_urls?.find(Boolean) ||
    occurrence.event.venue?.avatar_url ||
    occurrence.event.author?.avatar_url ||
    null
  );
}

export function mediaStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("/media/")) {
    const path = url.slice("/media/".length);
    return isSafeStoragePath(path) ? path : null;
  }
  for (const marker of MEDIA_MARKERS) {
    const index = url.indexOf(marker);
    if (index >= 0) {
      const path = decodeURIComponent(url.slice(index + marker.length).split("?")[0] ?? "");
      return isSafeStoragePath(path) ? path : null;
    }
  }
  return null;
}

export function isAllowedShareImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") {
      return ALLOWED_IMAGE_HOSTS.some((pattern) => pattern.test(parsed.hostname));
    }
    if (parsed.protocol === "http:") {
      return (
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
        parsed.port === "54321"
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function clip(value: string | null | undefined, max: number): string | null {
  const text = value?.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function isSafeStoragePath(path: string): boolean {
  const parts = path.split("/").filter(Boolean);
  return parts.length > 0 && parts.every((part) => /^[\w-][\w.-]*$/.test(part));
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}
