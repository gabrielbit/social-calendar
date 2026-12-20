import { fromZonedTime } from "date-fns-tz";
import type { Audience, OccurrenceDetail, ProfilePublic, SocialData, SocialDate } from "./types";

const ANA = "11111111-1111-4111-8111-111111111111";
const NICO = "22222222-2222-4222-8222-222222222222";
const EVENT_A = "33333333-3333-4333-8333-333333333333";
const EVENT_B = "44444444-4444-4444-8444-444444444444";
const OCC_A = "55555555-5555-4555-8555-555555555555";
const OCC_B = "66666666-6666-4666-8666-666666666666";

function at(days: number, hour: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  const local = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:00:00`;
  return fromZonedTime(local, "America/Argentina/Buenos_Aires").toISOString();
}

function plan(partial: Partial<SocialDate> & Pick<SocialDate, "occurrence_id" | "event_id" | "title" | "starts_at" | "ends_at">): SocialDate {
  return {
    all_day: false,
    timezone: "America/Argentina/Buenos_Aires",
    cover_image_url: null,
    author_id: ANA,
    author_slug: "ana",
    author_name: "Ana",
    zone: "San Telmo",
    city: "Buenos Aires",
    venue_name: "Sala Sur",
    distributable: true,
    activity_at: partial.starts_at,
    published_at: partial.starts_at,
    reposts: [],
    saved: false,
    going: false,
    overlap: false,
    contributions: [],
    following: false,
    suggested: true,
    own: false,
    ...partial,
  };
}

export const demoAudience: Audience = {
  id: null,
  name: "",
  slug: "",
  private: false,
  groups: [],
  follows: [],
  pending: [],
};

export function demoSocial(): SocialData {
  return {
    audience: demoAudience,
    events: [
      plan({
        occurrence_id: OCC_A,
        event_id: EVENT_A,
        title: "Clase abierta de danza",
        starts_at: at(1, 19),
        ends_at: at(1, 21),
        venue_name: "Estudio Norte",
        zone: "Palermo",
      }),
      plan({
        occurrence_id: OCC_B,
        event_id: EVENT_B,
        title: "Ensayo abierto",
        starts_at: at(2, 20),
        ends_at: at(2, 22),
        author_id: NICO,
        author_slug: "nico",
        author_name: "Nico",
        venue_name: "Club Social",
        zone: "San Telmo",
        reposts: [{ id: ANA, name: "Ana", slug: "ana", note: "Vale la pena llegar temprano.", shared_at: at(0, 10) }],
      }),
    ],
  };
}

export function demoProfile(slug: string): ProfilePublic | null {
  if (slug === "ana") {
    return {
      id: ANA,
      slug: "ana",
      display_name: "Ana",
      profile_type: "person",
      bio: "Comparte clases y ensayos.",
      avatar_url: null,
      public_location: "Buenos Aires",
      instagram_handle: null,
      whatsapp_phone: null,
      contact_email: null,
      allow_contact: false,
      is_private: false,
    };
  }
  if (slug === "nico") {
    return {
      id: NICO,
      slug: "nico",
      display_name: "Nico",
      profile_type: "person",
      bio: null,
      avatar_url: null,
      public_location: null,
      instagram_handle: null,
      whatsapp_phone: null,
      contact_email: null,
      allow_contact: false,
      is_private: false,
    };
  }
  return null;
}

export function demoDetail(id: string): OccurrenceDetail | null {
  const social = demoSocial().events.find((event) => event.occurrence_id === id);
  if (!social) return null;
  return {
    id: social.occurrence_id,
    event_id: social.event_id,
    starts_at: social.starts_at,
    ends_at: social.ends_at,
    all_day: social.all_day,
    timezone: social.timezone,
    cancelled: false,
    social,
    audience: demoAudience,
    event: {
      id: social.event_id,
      title: social.title,
      description_html: "<p>Plan de ejemplo para recorrer la app sin backend.</p>",
      visibility: "public",
      location_mode: "physical",
      online_url: null,
      site_url: null,
      cover_image_url: null,
      author_id: social.author_id,
      rrule: null,
      timezone: social.timezone,
      author: { slug: social.author_slug, display_name: social.author_name },
      venue: { name: social.venue_name ?? "", address: null, zone: social.zone, city: social.city },
    },
  };
}
