export type PlanGroup = { id: string; name: string; owner_id: string };

export type Audience = {
  id: string | null;
  name: string;
  slug: string;
  private: boolean;
  groups: PlanGroup[];
  follows: string[];
  pending: string[];
};

export type Repost = { id: string; name: string; slug: string; note: string; shared_at: string };

export type PersonalState = {
  saved: boolean;
  going: boolean;
  overlap: boolean;
  contributions: { group_id: string; added_by: string; name: string }[];
};

export type SocialDate = PersonalState & {
  occurrence_id: string;
  event_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  cover_image_url: string | null;
  author_id: string;
  author_slug: string;
  author_name: string;
  zone: string | null;
  city: string | null;
  venue_name: string | null;
  rrule?: string | null;
  distributable: boolean;
  activity_at: string;
  published_at: string;
  reposts: Repost[];
  following: boolean;
  suggested: boolean;
  own: boolean;
  is_free?: boolean;
  price_label?: string | null;
  site_url?: string | null;
};

export type Snapshot = {
  start: string;
  end: string;
  zone: string;
  day: boolean;
  place: string;
  mode: string;
  link: string | null;
  cancelled: boolean;
};

export type PlanChange = {
  occurrence_id: string;
  title: string | null;
  previous: Snapshot | null;
  current_details: Snapshot | null;
  going: boolean;
};

export type SocialData = { audience: Audience; events: SocialDate[] };

export type ProfilePublic = {
  id: string;
  slug: string;
  display_name: string;
  profile_type: string;
  bio: string | null;
  avatar_url: string | null;
  public_location: string | null;
  instagram_handle: string | null;
  whatsapp_phone: string | null;
  contact_email: string | null;
  allow_contact: boolean;
  is_private: boolean;
};

export type OccurrenceDetail = {
  id: string;
  event_id: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  cancelled: boolean;
  event: {
    id: string;
    title: string;
    description_html: string | null;
    visibility: "private" | "shared" | "public";
    location_mode: "physical" | "online" | "hybrid";
    online_url: string | null;
    site_url: string | null;
    cover_image_url: string | null;
    author_id: string;
    rrule: string | null;
    timezone: string;
    author?: { slug: string; display_name: string } | null;
    venue?: { name: string; address: string | null; zone: string | null; city: string | null } | null;
  };
  social: SocialDate | null;
  audience: Audience;
};

export type PendingIntent =
  | { intent: "save" | "follow"; target: string; next: string; label?: string }
  | { intent: "return"; next: string };
