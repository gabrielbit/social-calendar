import { redirect, notFound } from "next/navigation";
import { EventCreateForm } from "@/components/events/EventCreateForm";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReturnLink } from "@/components/layout/ReturnLink";
import { safeReturnPath } from "@/lib/return-to";
import { createClient } from "@/lib/supabase/server";
import { getEventForEdit } from "@/lib/queries";

export const metadata = {
  title: "Editar evento · Agenda Comunidad",
};

type Props = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ from?: string }>;
};

export default async function EditEventPage({ params, searchParams }: Props) {
  const { eventId } = await params;
  const { from } = await searchParams;
  const returnTo = safeReturnPath(from);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/auth/login?next=/events/${eventId}/edit`);

  const [initial, { data: profile }, { data: details }] = await Promise.all([
    getEventForEdit(eventId, user.id),
    supabase.from("profiles").select("id, display_name, slug, is_private").eq("id", user.id).maybeSingle(),
    supabase
      .from("events")
      .select("location_mode, online_url, timezone, editorial_status")
      .eq("id", eventId)
      .eq("author_id", user.id)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  if (!initial || !profile || !details) notFound();

  return (
    <Container className="py-10 sm:py-14">
      <ReturnLink explicit={returnTo} />
      <PageHeader title="Editar plan" description="Pegá una imagen con ⌘V para sumarla." />
      <EventCreateForm
        initial={{
          ...initial,
          timezone: details.timezone,
          locationMode: details.location_mode,
          onlineUrl: details.online_url ?? "",
          editorialStatus: details.editorial_status,
        }}
        publisher={{
          id: profile.id,
          name: profile.display_name,
          slug: profile.slug,
          isPrivate: profile.is_private,
        }}
        returnTo={returnTo}
      />
    </Container>
  );
}
