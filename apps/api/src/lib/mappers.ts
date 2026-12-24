type ProfileRow = {
  id: string;
  slug: string;
  display_name: string;
  profile_type: string;
  bio: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  public_location: string | null;
  links: unknown;
  default_event_visibility: string;
  birthday_month: number | null;
  birthday_day: number | null;
  birthday_year?: number | null;
  birthday_visibility: string;
  instagram_handle?: string | null;
  whatsapp_phone?: string | null;
  contact_email?: string | null;
  allow_contact?: boolean | null;
  onboarding_completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PublicProfileDto = {
  id: string;
  slug: string;
  displayName: string;
  profileType: string;
  bio: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  publicLocation: string | null;
  links: unknown;
  defaultEventVisibility: string;
  birthdayMonth: number | null;
  birthdayDay: number | null;
  birthdayVisibility: string;
  instagramHandle: string | null;
  whatsappPhone: string | null;
  contactEmail: string | null;
  allowContact: boolean;
  createdAt?: string;
};

export type OwnerProfileDto = PublicProfileDto & {
  birthdayYear: number | null;
  onboardingCompletedAt: string | null;
};

export function toPublicProfile(row: ProfileRow, opts?: { includeBirthday?: boolean }): PublicProfileDto {
  const includeBirthday = opts?.includeBirthday ?? false;
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    profileType: row.profile_type,
    bio: row.bio,
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url,
    publicLocation: row.public_location,
    links: row.links,
    defaultEventVisibility: row.default_event_visibility,
    birthdayMonth: includeBirthday ? row.birthday_month : null,
    birthdayDay: includeBirthday ? row.birthday_day : null,
    birthdayVisibility: row.birthday_visibility,
    instagramHandle: row.allow_contact === false ? null : (row.instagram_handle ?? null),
    whatsappPhone: row.allow_contact === false ? null : (row.whatsapp_phone ?? null),
    contactEmail: row.allow_contact === false ? null : (row.contact_email ?? null),
    allowContact: row.allow_contact !== false,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
  };
}

export function toOwnerProfile(row: ProfileRow): OwnerProfileDto {
  return {
    ...toPublicProfile(row, { includeBirthday: true }),
    instagramHandle: row.instagram_handle ?? null,
    whatsappPhone: row.whatsapp_phone ?? null,
    contactEmail: row.contact_email ?? null,
    allowContact: row.allow_contact !== false,
    birthdayYear: row.birthday_year ?? null,
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
  };
}

export type VenueRow = {
  id: string;
  kind: string | null;
  slug: string | null;
  name: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  country: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  bio: string | null;
  website_url: string | null;
  google_place_id: string | null;
  venue_type?: string | null;
  instagram_handle?: string | null;
  whatsapp_phone?: string | null;
  contact_email?: string | null;
  verified_at?: string | null;
  created_by: string | null;
  owner_id: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type VenueDto = {
  id: string;
  kind: string;
  slug: string | null;
  name: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  country: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string | null;
  websiteUrl: string | null;
  googlePlaceId: string | null;
  venueType: string | null;
  instagram: string | null;
  whatsapp: string | null;
  email: string | null;
  verified: boolean;
  isOwner: boolean;
  followersCount?: number;
  isFollowing?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};

/** Si el dueño verificado borra su cuenta, la edición no vuelve a quien había cargado el lugar. */
export function venueOwnerId(
  row: Pick<VenueRow, "owner_id" | "created_by" | "verified_at">,
): string | null {
  return row.owner_id ?? (row.verified_at ? null : row.created_by);
}

export function isVenueOwner(
  row: Pick<VenueRow, "owner_id" | "created_by" | "verified_at">,
  userId: string | null | undefined,
): boolean {
  if (!userId) return false;
  return venueOwnerId(row) === userId;
}

export function isVenueVerified(row: Pick<VenueRow, "owner_id" | "verified_at">): boolean {
  return Boolean(row.verified_at && row.owner_id);
}

export function toVenueDto(
  row: VenueRow,
  opts?: { viewerId?: string | null; followersCount?: number; isFollowing?: boolean },
): VenueDto {
  return {
    id: row.id,
    kind: row.kind ?? "address",
    slug: row.slug,
    name: row.name,
    address: row.address,
    city: row.city,
    zone: row.zone,
    country: row.country,
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url,
    bio: row.bio,
    websiteUrl: row.website_url,
    googlePlaceId: row.google_place_id,
    venueType: row.venue_type ?? null,
    instagram: row.instagram_handle ?? null,
    whatsapp: row.whatsapp_phone ?? null,
    email: row.contact_email ?? null,
    verified: isVenueVerified(row),
    isOwner: isVenueOwner(row, opts?.viewerId),
    ...(opts?.followersCount !== undefined ? { followersCount: opts.followersCount } : {}),
    ...(opts?.isFollowing !== undefined ? { isFollowing: opts.isFollowing } : {}),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export type VenueOccurrenceDto = {
  occurrenceId: string;
  eventId: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  title: string;
  coverImageUrl: string | null;
  venueAvatarUrl: string | null;
  visibility: string;
  authorId: string;
  authorSlug: string;
  authorName: string;
};

export function toVenueOccurrenceDto(
  row: Record<string, unknown>,
  venueAvatarUrl: string | null,
): VenueOccurrenceDto {
  const cover = row.cover_image_url ? String(row.cover_image_url) : null;
  return {
    occurrenceId: String(row.occurrence_id),
    eventId: String(row.event_id),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    allDay: Boolean(row.all_day),
    timezone: String(row.timezone),
    title: String(row.title),
    // Sin foto propia, el evento usa la foto del lugar (fase 3 en las demás vistas).
    coverImageUrl: cover ?? venueAvatarUrl,
    venueAvatarUrl,
    visibility: String(row.visibility),
    authorId: String(row.author_id),
    authorSlug: String(row.author_slug),
    authorName: String(row.author_name),
  };
}

export type OccurrenceDto = {
  occurrenceId: string;
  eventId: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  title: string;
  coverImageUrl: string | null;
  visibility: string;
  originalPromoterId: string;
  originalPromoterSlug: string;
  originalPromoterName: string;
  hostAgendaId: string;
  inclusionReason: string;
};

export function toOccurrenceDto(row: Record<string, unknown>): OccurrenceDto {
  return {
    occurrenceId: String(row.occurrence_id),
    eventId: String(row.event_id),
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    allDay: Boolean(row.all_day),
    timezone: String(row.timezone),
    title: String(row.title),
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    visibility: String(row.visibility),
    originalPromoterId: String(row.original_promoter_id),
    originalPromoterSlug: String(row.original_promoter_slug),
    originalPromoterName: String(row.original_promoter_name),
    hostAgendaId: String(row.host_agenda_id),
    inclusionReason: String(row.inclusion_reason),
  };
}
