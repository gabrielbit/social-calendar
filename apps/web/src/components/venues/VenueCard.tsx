import { BadgeCheck } from "lucide-react";
import { venueTypeLabel } from "@agenda/domain";
import { TrackLink } from "@/components/analytics/TrackLink";
import type { AnalyticsOrigin } from "@/lib/analytics";
import { profileMediaUrl } from "@/lib/profile-media";

export type VenueCardData = {
  id: string;
  slug: string;
  name: string;
  avatar_url: string | null;
  address: string | null;
  zone: string | null;
  venue_type?: string | null;
  verified?: boolean;
};

export function VenueCard({ venue, origen }: { venue: VenueCardData; origen: AnalyticsOrigin }) {
  const image = profileMediaUrl(venue.avatar_url, 160);
  const detail = [venueTypeLabel(venue.venue_type), venue.zone ?? venue.address].filter(Boolean).join(" · ");
  return (
    <TrackLink
      href={`/l/${venue.slug}`}
      origen={origen}
      accion="abrir"
      objeto="lugar"
      className="flex items-center gap-3 rounded-2xl border border-border p-3 transition-colors hover:border-accent/40"
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className="size-12 shrink-0 rounded-xl object-cover" />
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft font-medium text-accent">
          {venue.name.charAt(0).toUpperCase()}
        </span>
      )}
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <span className="truncate">{venue.name}</span>
          {venue.verified ? <BadgeCheck className="size-4 shrink-0 text-accent-300" aria-label="Verificado" /> : null}
        </span>
        {detail ? <span className="block truncate text-sm text-ink-muted">{detail}</span> : null}
      </span>
    </TrackLink>
  );
}
