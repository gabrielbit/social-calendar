import { notFound } from "next/navigation";
import Image from "next/image";
import { ExternalLink, MapPin } from "lucide-react";
import type { Metadata } from "next";
import { buildGoogleMapsUrl } from "@agenda/domain";

function dedupeLocationParts(parts: string[]): string[] {
  const seen = new Set<string>();
  return parts.filter((part) => {
    const key = part.trim().toLocaleLowerCase("es");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
import { ShareBar } from "@/components/agenda/ShareBar";
import { Container } from "@/components/layout/Container";
import { VenueEditDialog } from "@/components/venues/VenueEditDialog";
import { VenueFollowButton } from "@/components/venues/VenueFollowButton";
import { VenueProfileClient } from "@/components/venues/VenueProfileClient";
import { appUrl } from "@/lib/dates";
import { profileMediaUrl } from "@/lib/profile-media";
import { createClient } from "@/lib/supabase/server";
import {
  readVenueBySlug,
  readVenueFollowState,
  readVenueOccurrences,
} from "@/lib/venue-queries";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const venue = await readVenueBySlug(slug);
  if (!venue) return { title: "Lugar no encontrado" };

  const placeLine = dedupeLocationParts(
    [venue.address, venue.zone, venue.city].filter(Boolean) as string[],
  ).join(" · ");
  const description =
    venue.bio?.slice(0, 160) ||
    (placeLine ? `Eventos y calendario de ${venue.name} · ${placeLine}` : `Eventos y calendario de ${venue.name}`);
  const canonical = appUrl(`/l/${venue.slug}`);

  return {
    title: `${venue.name} · Agenda Comunidad`,
    description,
    alternates: { canonical },
    openGraph: {
      title: venue.name,
      description,
      url: canonical,
      type: "website",
      locale: "es_AR",
      siteName: "Agenda Comunidad",
    },
    twitter: {
      card: "summary_large_image",
      title: venue.name,
      description,
    },
  };
}

export default async function VenueProfilePage({ params }: Props) {
  const { slug } = await params;
  const venue = await readVenueBySlug(slug);
  if (!venue) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isOwner = Boolean(user && (venue.owner_id ?? venue.created_by) === user.id);

  const now = new Date();
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();

  const [followState, events] = await Promise.all([
    readVenueFollowState(venue.id, user?.id),
    readVenueOccurrences(venue.id, venue.avatar_url, from, to),
  ]);

  const addressParts = dedupeLocationParts(
    [venue.address, venue.zone, venue.city].filter(Boolean) as string[],
  );
  const addressLabel = addressParts.join(" · ");
  const mapsUrl =
    addressParts.length > 0
      ? buildGoogleMapsUrl(dedupeLocationParts([venue.name, ...addressParts]).join(", "))
      : null;

  const shareEvents = events
    .filter((e) => Date.parse(e.ends_at) > Date.now())
    .map((e) => ({
      occurrenceId: e.occurrence_id,
      title: e.title,
      startsAt: e.starts_at,
      endsAt: e.ends_at,
      allDay: e.all_day,
      timezone: e.timezone,
    }));

  const avatar = profileMediaUrl(venue.avatar_url);

  return (
    <Container className="py-8 sm:py-12">
      <header className="mb-8">
        <div className="flex items-start gap-4 sm:gap-5">
          {avatar ? (
            <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl sm:size-20">
              <Image
                src={avatar}
                alt=""
                fill
                unoptimized
                className="object-cover"
                sizes="80px"
              />
            </div>
          ) : (
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-surface text-xl font-medium text-accent sm:size-20">
              {venue.name.charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <h1 className="page-title">{venue.name}</h1>
            <p className="mt-1 text-sm text-ink-muted">
              Lugar · /l/{venue.slug}
            </p>
            {addressLabel ? (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
                <MapPin className="size-3.5 shrink-0 text-ink-faint" aria-hidden />
                {mapsUrl ? (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-divider underline-offset-4 hover:text-accent-300"
                  >
                    {addressLabel}
                  </a>
                ) : (
                  addressLabel
                )}
              </p>
            ) : null}
            {venue.website_url ? (
              <p className="mt-1.5 text-sm">
                <a
                  href={venue.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-accent-300 hover:underline"
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  {venue.website_url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}
                </a>
              </p>
            ) : null}
            {venue.bio ? (
              <p className="mt-3 max-w-xl text-pretty text-sm text-ink-muted">{venue.bio}</p>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {isOwner ? (
            <VenueEditDialog venue={venue} />
          ) : (
            <VenueFollowButton
              slug={venue.slug}
              initialFollowing={followState.isFollowing}
              initialCount={followState.followersCount}
              loggedIn={Boolean(user)}
            />
          )}
          <ShareBar
            title={venue.name}
            path={`/l/${venue.slug}`}
            events={shareEvents}
            label="Compartir lugar"
          />
        </div>
      </header>

      <VenueProfileClient slug={venue.slug} venueName={venue.name} events={events} />
    </Container>
  );
}
