import { notFound } from "next/navigation";
import Image from "next/image";
import { BadgeCheck, ExternalLink, MapPin, Navigation } from "lucide-react";
import type { Metadata } from "next";
import { buildInstagramProfileUrl, buildMapLinks, venueTypeLabel } from "@agenda/domain";
import { ShareBar } from "@/components/agenda/ShareBar";
import { ContactLinks } from "@/components/contact/ContactLinks";
import { Container } from "@/components/layout/Container";
import { DirectionsLink } from "@/components/venues/DirectionsLink";
import { VenueClaim } from "@/components/venues/VenueClaim";
import { VenueEditDialog } from "@/components/venues/VenueEditDialog";
import { VenueFollowButton } from "@/components/venues/VenueFollowButton";
import { VenueProfileClient } from "@/components/venues/VenueProfileClient";
import { appUrl } from "@/lib/dates";
import { profileMediaUrl } from "@/lib/profile-media";
import { venueAddress, venueSharePreview } from "@/lib/share-preview";
import { createClient } from "@/lib/supabase/server";
import {
  isVenueOwner,
  isVenueVerified,
  readIsAdmin,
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

  const { title, description } = venueSharePreview(venue);
  const canonical = appUrl(`/l/${venue.slug}`);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: "website", locale: "es_AR", siteName: "Agenda Social" },
    twitter: { card: "summary_large_image", title, description },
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

  const now = new Date();
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();

  const [followState, events, isAdmin] = await Promise.all([
    readVenueFollowState(venue.id, user?.id),
    readVenueOccurrences(venue.id, venue.avatar_url, from, to),
    readIsAdmin(user?.id),
  ]);

  const isOwner = isVenueOwner(venue, user?.id);
  const canEdit = isOwner || isAdmin;
  const verified = isVenueVerified(venue);
  const typeLabel = venueTypeLabel(venue.venue_type);
  const address = venueAddress(venue);
  const place = {
    name: venue.name,
    address: venue.address,
    zone: venue.zone,
    city: venue.city,
    googlePlaceId: venue.google_place_id,
  };
  const cover = profileMediaUrl(venue.cover_url);
  const avatar = profileMediaUrl(venue.avatar_url);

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

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "EventVenue",
    name: venue.name,
    url: appUrl(`/l/${venue.slug}`),
    description: venue.bio ?? undefined,
    image: [cover, avatar].filter((url): url is string => Boolean(url)).map((url) => new URL(url, appUrl("/")).href),
    address: address
      ? {
          "@type": "PostalAddress",
          streetAddress: venue.address ?? undefined,
          addressLocality: venue.city ?? venue.zone ?? undefined,
        }
      : undefined,
    hasMap: address ? buildMapLinks(place)?.google : undefined,
    telephone: venue.whatsapp_phone ? `+${venue.whatsapp_phone}` : undefined,
    email: venue.contact_email ?? undefined,
    sameAs: [
      venue.website_url,
      venue.instagram_handle ? buildInstagramProfileUrl(venue.instagram_handle) : null,
    ].filter(Boolean),
  };

  return (
    <Container className="py-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <header className="mb-8">
        {cover ? (
          <div className="relative mb-5 aspect-[2/1] w-full overflow-hidden rounded-2xl bg-surface sm:aspect-[3/1]">
            <Image src={cover} alt="" fill priority unoptimized className="object-cover" sizes="(max-width: 1024px) 100vw, 1024px" />
          </div>
        ) : null}

        <div className="flex items-start gap-4 sm:gap-5">
          {avatar ? (
            <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl sm:size-20">
              <Image src={avatar} alt="" fill unoptimized className="object-cover" sizes="80px" />
            </div>
          ) : (
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-surface text-xl font-medium text-accent sm:size-20">
              {venue.name.charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <h1 className="page-title break-words">{venue.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
              <span>{typeLabel ?? "Lugar"}</span>
              {verified ? (
                <span className="inline-flex items-center gap-1 text-accent-300">
                  <BadgeCheck className="size-4" aria-hidden />
                  Verificado
                </span>
              ) : null}
            </p>
          </div>
        </div>

        {address ? (
          <p className="mt-4 flex items-start gap-2 text-sm text-ink-muted">
            <MapPin className="mt-0.5 size-4 shrink-0 text-ink-faint" aria-hidden />
            <DirectionsLink
              place={place}
              origen="lugar"
              className="underline decoration-divider underline-offset-4 hover:text-accent-300"
            >
              {address}
            </DirectionsLink>
          </p>
        ) : null}
        {venue.website_url ? (
          <p className="mt-2 text-sm">
            <a
              href={venue.website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-2 text-accent-300 hover:underline"
            >
              <ExternalLink className="size-4 shrink-0" aria-hidden />
              <span className="truncate">
                {venue.website_url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}
              </span>
            </a>
          </p>
        ) : null}
        {venue.bio ? (
          <p className="mt-4 max-w-2xl whitespace-pre-line text-pretty text-sm text-ink-muted">{venue.bio}</p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {canEdit ? <VenueEditDialog venue={venue} /> : null}
          {!isOwner ? (
            <VenueFollowButton
              slug={venue.slug}
              venueName={venue.name}
              initialFollowing={followState.isFollowing}
              initialCount={followState.followersCount}
              loggedIn={Boolean(user)}
            />
          ) : null}
          {address ? (
            <DirectionsLink place={place} origen="lugar" className="btn-secondary">
              <Navigation className="size-3.5" aria-hidden />
              Cómo llegar
            </DirectionsLink>
          ) : null}
          <ShareBar title={venue.name} path={`/l/${venue.slug}`} events={shareEvents} label="Compartir lugar" />
          <ContactLinks
            contact={{
              allowContact: true,
              instagram: venue.instagram_handle,
              whatsapp: venue.whatsapp_phone,
              email: venue.contact_email,
            }}
            message={`Hola, vi el perfil de ${venue.name} en Agenda Social.`}
            emailSubject={`Consulta para ${venue.name}`}
          />
        </div>

        {isOwner && followState.followersCount > 0 ? (
          <p className="mt-4 text-sm text-ink-muted">
            {followState.followersCount === 1
              ? "1 persona sigue este lugar."
              : `${followState.followersCount} personas siguen este lugar.`}
          </p>
        ) : null}
        {venue.profile_ready && !verified ? (
          <div className="mt-4">
            <VenueClaim slug={venue.slug} venueName={venue.name} loggedIn={Boolean(user)} isOwner={isOwner} />
          </div>
        ) : null}
      </header>

      <VenueProfileClient slug={venue.slug} venueName={venue.name} events={events} />
    </Container>
  );
}
