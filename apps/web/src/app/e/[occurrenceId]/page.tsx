import { notFound } from "next/navigation";
import { EventDetailView } from "@/components/events/EventDetailView";
import { Container } from "@/components/layout/Container";
import { getOccurrenceDetail } from "@/lib/queries";
import { appUrl } from "@/lib/dates";
import { profileMediaUrl } from "@/lib/profile-media";
import { eventSharePreview } from "@/lib/share-preview";
import { createClient } from "@/lib/supabase/server";
import { safeReturnPath } from "@/lib/return-to";
import type { Metadata } from "next";

type Props = { params: Promise<{ occurrenceId: string }>; searchParams: Promise<{ volver?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { occurrenceId } = await params;
  const occurrence = await getOccurrenceDetail(occurrenceId);
  if (!occurrence) return { title: "Evento no encontrado" };

  const preview = eventSharePreview(occurrence);
  const canonical = appUrl(`/e/${occurrenceId}`);

  return {
    title: preview.title,
    description: preview.description,
    alternates: { canonical },
    openGraph: {
      title: preview.title,
      description: preview.description,
      url: canonical,
      type: "website",
      locale: "es_AR",
      siteName: "Agenda Comunidad",
    },
    twitter: {
      card: "summary_large_image",
      title: preview.title,
      description: preview.description,
    },
  };
}

function absoluteMediaUrl(url: string | null): string | undefined {
  const media = profileMediaUrl(url);
  if (!media) return undefined;
  return media.startsWith("http") ? media : appUrl(media);
}

function buildJsonLd(occurrence: NonNullable<Awaited<ReturnType<typeof getOccurrenceDetail>>>) {
  const { event } = occurrence;
  if (event.location_mode === "online" || !occurrence.social.events[0]?.distributable) return null;

  const locationParts = [
    event.venue?.name,
    event.venue?.address,
    event.venue?.zone,
    event.venue?.city,
  ].filter(Boolean);

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    startDate: occurrence.starts_at,
    endDate: occurrence.ends_at,
    eventAttendanceMode:
      event.location_mode === "hybrid"
        ? "https://schema.org/MixedEventAttendanceMode"
        : "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    description: event.description_html?.replace(/<[^>]+>/g, " "),
    image: absoluteMediaUrl(event.cover_image_url ?? event.venue?.avatar_url ?? null),
    url: appUrl(`/e/${occurrence.id}`),
    ...(locationParts.length > 0
      ? {
          location: {
            "@type": "Place",
            name: event.venue?.name ?? locationParts.join(", "),
            address: event.venue?.address ?? undefined,
          },
        }
      : {}),
    offers: event.is_free
      ? { "@type": "Offer", price: "0", priceCurrency: "ARS", availability: "https://schema.org/InStock" }
      : event.price_label
        ? { "@type": "Offer", description: event.price_label }
        : undefined,
  };
}

export default async function CanonicalEventPage({ params, searchParams }: Props) {
  const { occurrenceId } = await params;
  const { volver } = await searchParams;
  const occurrence = await getOccurrenceDetail(occurrenceId);
  if (!occurrence) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const jsonLd = buildJsonLd(occurrence);

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g,"\\u003c") }}
        />
      )}
      <Container className="py-10 sm:py-14">
      <EventDetailView
        occurrence={occurrence}
        canEdit={Boolean(
          user && (user.id === occurrence.event.author_id || user.id === occurrence.event.author?.id),
        )}
        returnTo={safeReturnPath(volver)}
      />
      </Container>
    </>
  );
}
