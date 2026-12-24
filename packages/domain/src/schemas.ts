import { z } from "zod";

export const ProfileTypeSchema = z.enum([
  "person",
  "band",
  "collective",
  "producer",
  "venue",
  "organization",
]);
export type ProfileType = z.infer<typeof ProfileTypeSchema>;

export const EventVisibilitySchema = z.enum(["private", "shared", "public"]);
export type EventVisibility = z.infer<typeof EventVisibilitySchema>;

export const EditorialStatusSchema = z.enum(["draft", "published", "cancelled"]);
export type EditorialStatus = z.infer<typeof EditorialStatusSchema>;

export const BirthdayVisibilitySchema = z.enum(["hidden", "followers", "public"]);
export type BirthdayVisibility = z.infer<typeof BirthdayVisibilitySchema>;

export const RsvpStatusSchema = z.enum(["going", "not_going"]);
export type RsvpStatus = z.infer<typeof RsvpStatusSchema>;

export const TicketStatusSchema = z.enum(["no_aplica", "pendiente", "comprada"]);
export type TicketStatus = z.infer<typeof TicketStatusSchema>;

export const ContactTypeSchema = z.enum(["url", "whatsapp", "email"]);
export type ContactType = z.infer<typeof ContactTypeSchema>;

export const LocationModeSchema = z.enum(["physical", "online", "hybrid"]);
export type LocationMode = z.infer<typeof LocationModeSchema>;

// place: lugar público con perfil (slug, foto, URL, seguidores).
// address: dirección privada de quien la creó, como las sedes históricas.
export const VenueKindSchema = z.enum(["place", "address"]);
export type VenueKind = z.infer<typeof VenueKindSchema>;

export const VENUE_TYPES = {
  "sala-de-musica": "Sala de música",
  teatro: "Teatro",
  "centro-cultural": "Centro cultural",
  bar: "Bar",
  restaurante: "Restaurante",
  club: "Club",
  galeria: "Galería",
  museo: "Museo",
  cine: "Cine",
  estudio: "Estudio o taller",
  libreria: "Librería",
  "aire-libre": "Espacio al aire libre",
  otro: "Otro",
} as const;
export type VenueType = keyof typeof VENUE_TYPES;
export const VenueTypeSchema = z.enum(Object.keys(VENUE_TYPES) as [VenueType, ...VenueType[]]);

export function venueTypeLabel(value: string | null | undefined): string | null {
  if (!value || value === "otro") return null;
  return Object.hasOwn(VENUE_TYPES, value) ? VENUE_TYPES[value as VenueType] : null;
}

export const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";

export const SlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido");

export const ContactSchema = z.object({
  type: ContactTypeSchema,
  value: z.string().min(1).max(500),
  label: z.string().max(80).optional(),
});

export const CreateProfileSchema = z.object({
  displayName: z.string().min(1).max(120),
  slug: SlugSchema,
  profileType: ProfileTypeSchema.default("person"),
  bio: z.string().max(2000).optional(),
  defaultEventVisibility: EventVisibilitySchema.default("shared"),
  birthdayMonth: z.number().int().min(1).max(12).optional(),
  birthdayDay: z.number().int().min(1).max(31).optional(),
  birthdayYear: z.number().int().min(1900).max(2100).optional(),
  birthdayVisibility: BirthdayVisibilitySchema.default("followers"),
  instagramHandle: z.string().max(80).nullable().optional(),
  whatsappPhone: z.string().max(32).nullable().optional(),
  contactEmail: z.string().max(200).nullable().optional(),
  allowContact: z.boolean().optional(),
});
export type CreateProfileInput = z.infer<typeof CreateProfileSchema>;

export const CreateEventSchema = z.object({
  title: z.string().min(1).max(200),
  slug: SlugSchema.optional(),
  descriptionHtml: z.string().max(50_000).optional(),
  visibility: EventVisibilitySchema.optional(),
  editorialStatus: EditorialStatusSchema.default("published"),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  allDay: z.boolean().default(false),
  timezone: z.string().default(DEFAULT_TIMEZONE),
  rrule: z.string().max(500).nullable().optional(),
  locationMode: LocationModeSchema.default("physical"),
  venueId: z.string().uuid().nullable().optional(),
  locationLabel: z.string().max(300).nullable().optional(),
  onlineUrl: z.string().url().nullable().optional(),
  siteUrl: z.string().url().nullable().optional(),
  ticketsUrl: z.string().url().nullable().optional(),
  isFree: z.boolean().default(false),
  priceLabel: z.string().max(120).nullable().optional(),
  ticketDeadlineAt: z.string().datetime({ offset: true }).nullable().optional(),
  contact: ContactSchema.nullable().optional(),
  allowContact: z.boolean().optional(),
  contactInstagram: z.string().max(80).nullable().optional(),
  contactWhatsapp: z.string().max(32).nullable().optional(),
  contactEmail: z.string().max(200).nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
  language: z.string().max(16).default("es"),
  ageRestriction: z.string().max(80).nullable().optional(),
  accessibilityNotes: z.string().max(1000).nullable().optional(),
  coverImageUrl: z.string().url().nullable().optional(),
  galleryUrls: z.array(z.string().url()).max(12).default([]),
  tagSlugs: z.array(SlugSchema).max(20).default([]),
  linkedBirthday: z.boolean().default(false),
});
export type CreateEventInput = z.infer<typeof CreateEventSchema>;

// La foto del lugar es opcional: sin foto se muestra la inicial y el lugar
// puede sumarla después editando su perfil.
export const CreateVenueSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: VenueKindSchema.default("place"),
  slug: SlugSchema.optional(),
  address: z.string().trim().max(300).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  zone: z.string().trim().max(120).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
  avatarUrl: z.string().url().nullable().optional(),
  coverUrl: z.string().url().nullable().optional(),
  bio: z.string().max(2000).nullable().optional(),
  websiteUrl: z.string().url().nullable().optional(),
  googlePlaceId: z.string().trim().min(1).max(200).nullable().optional(),
  venueType: VenueTypeSchema.nullable().optional(),
  instagram: z.string().trim().max(200).nullable().optional(),
  whatsapp: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
});
export type CreateVenueInput = z.infer<typeof CreateVenueSchema>;

export const UpdateVenueSchema = CreateVenueSchema.partial();
export type UpdateVenueInput = z.infer<typeof UpdateVenueSchema>;

export const VenueClaimSchema = z.object({
  role: z.string().trim().min(2, "Contanos qué hacés en el lugar").max(80),
  contact: z.string().trim().min(5, "Dejanos un teléfono o email para confirmar").max(200),
  message: z.string().trim().max(1000).nullable().optional(),
});
export type VenueClaimInput = z.infer<typeof VenueClaimSchema>;

export const SearchQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  tags: z.array(SlugSchema).default([]),
  zone: z.string().max(120).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().positive().max(100).optional(),
  q: z.string().max(200).optional(),
  profileType: ProfileTypeSchema.optional(),
  mode: z.enum(["feed", "carousel", "sections"]).default("feed"),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(50).default(20),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const RsvpInputSchema = z.object({
  occurrenceId: z.string().uuid(),
  status: RsvpStatusSchema,
  profileVisible: z.boolean().default(true),
  ticketStatus: TicketStatusSchema.default("no_aplica"),
});
export type RsvpInput = z.infer<typeof RsvpInputSchema>;

export const AgentProviderSchema = z.enum(["openai", "anthropic", "deepseek"]);
export type AgentProvider = z.infer<typeof AgentProviderSchema>;

export const AgentEventDraftSchema = z.object({
  title: z.string().min(1).max(200),
  descriptionHtml: z.string().max(50_000).nullish(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  allDay: z.boolean().default(false),
  timezone: z.string().default(DEFAULT_TIMEZONE),
  locationMode: LocationModeSchema.default("physical"),
  locationLabel: z.string().max(300).nullish(),
  onlineUrl: z.string().url().nullish(),
  siteUrl: z.string().url().nullish(),
  ticketsUrl: z.string().url().nullish(),
  isFree: z.boolean().default(false),
  priceLabel: z.string().max(120).nullish(),
  coverImageUrl: z.string().url().nullish(),
  galleryUrls: z.array(z.string().url()).max(12).default([]),
  tagSlugs: z.array(SlugSchema).max(20).default([]),
});
export type AgentEventDraft = z.infer<typeof AgentEventDraftSchema>;

export const AgendaSourceSchema = z.object({
  sourceProfileId: z.string().uuid().optional(),
  tagSlugs: z.array(SlugSchema).default([]),
  mode: z.enum(["all_public", "tags_intersection"]).default("all_public"),
  enabled: z.boolean().default(true),
});
export type AgendaSourceInput = z.infer<typeof AgendaSourceSchema>;
