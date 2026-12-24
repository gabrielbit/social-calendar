import {
  normalizeContactEmail,
  normalizeInstagramHandle,
  normalizeWhatsAppPhone,
  SlugSchema,
  type UpdateVenueInput,
  type VenueType,
} from "@agenda/domain";
import type { VenueProfileRecord } from "./venue-queries";

export type VenueForm = {
  name: string;
  slug: string;
  venueType: string;
  address: string;
  /** Solo cuando se eligió una sugerencia de Google. */
  googlePlaceId: string | null;
  zone: string;
  city: string;
  websiteUrl: string;
  instagram: string;
  whatsapp: string;
  email: string;
  bio: string;
  avatarUrl: string | null;
  coverUrl: string | null;
};

export function venueForm(venue: VenueProfileRecord): VenueForm {
  return {
    name: venue.name,
    slug: venue.slug,
    venueType: venue.venue_type ?? "",
    address: venue.address ?? "",
    googlePlaceId: null,
    zone: venue.zone ?? "",
    city: venue.city ?? "",
    websiteUrl: venue.website_url ?? "",
    instagram: venue.instagram_handle ?? "",
    whatsapp: venue.whatsapp_phone ?? "",
    email: venue.contact_email ?? "",
    bio: venue.bio ?? "",
    avatarUrl: venue.avatar_url,
    coverUrl: venue.cover_url,
  };
}

function webUrl(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const url = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const parsed = new URL(url);
    if (/^https?:$/.test(parsed.protocol) && parsed.hostname.includes(".")) return url;
  } catch {
    // Se informa abajo.
  }
  throw new Error("Revisá el sitio web: tiene que ser una dirección como teatro.com.ar.");
}

function checked(value: string, normalize: (raw: string) => string | null, message: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const result = normalize(text);
  if (!result) throw new Error(message);
  return result;
}

/** Solo lo que cambió: así no se pisa lo que otra persona editó mientras tanto. */
export function venuePatch(initial: VenueForm, form: VenueForm): UpdateVenueInput {
  const patch: UpdateVenueInput = {};
  const changed = (key: keyof VenueForm) => (form[key] ?? "") !== (initial[key] ?? "");

  if (changed("name")) {
    if (!form.name.trim()) throw new Error("Escribí el nombre del lugar.");
    patch.name = form.name.trim();
  }
  if (changed("slug")) {
    const slug = SlugSchema.safeParse(form.slug.replace(/-+$/, ""));
    if (!slug.success) {
      throw new Error("El enlace lleva entre 2 y 64 letras minúsculas, números y guiones.");
    }
    patch.slug = slug.data;
  }
  if (changed("venueType")) patch.venueType = (form.venueType || null) as VenueType | null;
  if (changed("address") || form.googlePlaceId) {
    patch.address = form.address.trim() || null;
    patch.googlePlaceId = form.googlePlaceId;
  }
  if (changed("zone")) patch.zone = form.zone.trim() || null;
  if (changed("city")) patch.city = form.city.trim() || null;
  if (changed("websiteUrl")) patch.websiteUrl = webUrl(form.websiteUrl);
  if (changed("instagram")) {
    patch.instagram = checked(form.instagram, normalizeInstagramHandle, "Revisá el usuario de Instagram.");
  }
  if (changed("whatsapp")) {
    patch.whatsapp = checked(form.whatsapp, normalizeWhatsAppPhone, "Revisá el WhatsApp: incluí el código de área.");
  }
  if (changed("email")) {
    patch.email = checked(form.email, normalizeContactEmail, "Revisá el email de contacto.");
  }
  if (changed("bio")) patch.bio = form.bio.trim() || null;
  if (changed("avatarUrl")) patch.avatarUrl = form.avatarUrl;
  if (changed("coverUrl")) patch.coverUrl = form.coverUrl;
  return patch;
}

export function slugDraft(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64);
}
