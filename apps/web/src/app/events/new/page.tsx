import { redirect } from "next/navigation";
import { EventCreateForm } from "@/components/events/EventCreateForm";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReturnLink } from "@/components/layout/ReturnLink";
import { safeReturnPath } from "@/lib/return-to";
import { createClient } from "@/lib/supabase/server";
import { currentUser } from "@/lib/supabase/user";

export const metadata = {
  title: "Publicar un plan · Agenda Social",
};

type Props = {
  searchParams: Promise<{ date?: string; from?: string }>;
};

export default async function NewEventPage({ searchParams }: Props) {
  const supabase = await createClient();
  const user = await currentUser();
  const { date, from } = await searchParams;
  const returnTo = safeReturnPath(from);
  const { data: profile, error } = user
    ? await supabase
        .from("profiles")
        .select("id, display_name, slug, is_private, instagram_handle, whatsapp_phone, contact_email, allow_contact")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null, error: null };
  if (error) throw new Error("No se pudo comprobar tu audiencia.");
  if (user && !profile) redirect("/onboarding?next=/events/new");

  return (
    <Container className="py-10 sm:py-14">
      <ReturnLink explicit={returnTo} />
      <PageHeader
        title="Publicar un plan"
        description="Publicá un plan, aunque no lo organices vos. Pegá una imagen con ⌘V o elegila desde el disco."
      />
      <EventCreateForm
        returnTo={returnTo}
        defaultDate={date}
        defaultContact={
          profile
            ? {
                allowContact: profile.allow_contact ?? true,
                instagram: profile.instagram_handle ?? "",
                whatsapp: profile.whatsapp_phone ?? "",
                email: profile.contact_email ?? "",
              }
            : undefined
        }
        publisher={
          profile
            ? {
                id: profile.id,
                name: profile.display_name,
                slug: profile.slug,
                isPrivate: profile.is_private,
              }
            : null
        }
      />
    </Container>
  );
}
