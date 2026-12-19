import { notFound } from "next/navigation";
import { EventDetailView } from "@/components/events/EventDetailView";
import { Container } from "@/components/layout/Container";
import { getOccurrenceDetail, getProfileBySlug } from "@/lib/queries";
import type { Metadata } from "next";
import { appUrl } from "@/lib/dates";
import { eventSharePreview } from "@/lib/share-preview";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ agendaSlug: string; occurrenceId: string }>;
};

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

export default async function ContextualEventPage({ params }: Props) {
  const { agendaSlug, occurrenceId } = await params;
  const [profile, occurrence] = await Promise.all([
    getProfileBySlug(agendaSlug),
    getOccurrenceDetail(occurrenceId),
  ]);

  if (!profile || !occurrence) notFound();
  if (profile.id !== occurrence.event.author_id &&
      !occurrence.social.events[0]?.reposts.some(post=>post.id===profile.id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <Container className="py-10 sm:py-14">
      <p className="mb-6 text-sm text-ink-faint">
        Evento en la agenda de{" "}
        <span className="text-ink">{profile.display_name}</span>
      </p>
      <EventDetailView
        occurrence={occurrence}
        agendaSlug={agendaSlug}
        curatedFrom={
          profile.slug !== occurrence.event.author?.slug
            ? { slug: profile.slug, display_name: profile.display_name }
            : null
        }
        showCanonicalLink
        canEdit={Boolean(
          user && (user.id === occurrence.event.author_id || user.id === occurrence.event.author?.id),
        )}
      />
    </Container>
  );
}
