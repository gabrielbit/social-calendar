import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { FollowButton } from "@/components/agenda/FollowButton";
import { ProfilePrivacy } from "@/components/agenda/ProfilePrivacy";
import { IdentitySetup } from "@/components/settings/IdentitySetup";
import { CalendarSettings } from "@/components/settings/CalendarOffer";
import { isAutoProfileSlug } from "@agenda/domain";
import { ShareBar } from "@/components/agenda/ShareBar";
import { SocialProfile } from "@/components/social/SocialProfile";
import { Container } from "@/components/layout/Container";
import { appUrl } from "@/lib/dates";
import { profileMediaUrl } from "@/lib/profile-media";
import { publicExport, readProfile, relationships } from "@/lib/profile-queries";
import { profileSharePreview } from "@/lib/share-preview";
import { profileTypeLabel } from "@/lib/labels";
import { ContactLinks } from "@/components/contact/ContactLinks";
import { ReturnLink } from "@/components/layout/ReturnLink";
import { createClient } from "@/lib/supabase/server";
import { currentUser } from "@/lib/supabase/user";
import { parseAgendaVista } from "@/lib/person-agenda";
import type { Metadata } from "next";

type Props = {
  params: Promise<{ agendaSlug: string }>;
  searchParams: Promise<{ vista?: string; fecha?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { agendaSlug } = await params;
  let profile: Awaited<ReturnType<typeof readProfile>> = null;
  try {
    profile = await readProfile(agendaSlug);
  } catch {
    return { title: "Agenda Social" };
  }
  if (!profile) return { title: "Agenda no encontrada" };
  const canonical = appUrl(`/a/${agendaSlug}`);
  const preview = profileSharePreview(profile);
  return {
    title: preview.title,
    description: preview.description,
    robots: profile.is_private ? { index: false, follow: false } : undefined,
    alternates: { canonical },
    openGraph: {
      title: preview.title,
      description: preview.description,
      url: canonical,
      type: "profile",
      locale: "es_AR",
      siteName: "Agenda Social",
    },
    twitter: {
      card: "summary_large_image",
      title: preview.title,
      description: preview.description,
    },
  };
}

export default async function AgendaPage({ params, searchParams }: Props) {
  const { agendaSlug } = await params;
  const { vista, fecha } = await searchParams;
  const profile = await readProfile(agendaSlug);
  if (!profile) notFound();
  const calendarView = parseAgendaVista(vista) !== "lista";

  const supabase = await createClient();
  const user = await currentUser();

  const isOwn = user?.id === profile.id;
  const [{ following, pending }, { count }, events] = await Promise.all([
    relationships(user?.id, isOwn ? [] : [profile.id]),
    isOwn
      ? supabase.from("follow_requests").select("follower_id", { head: true, count: "exact" }).eq("following_id", profile.id)
      : { count: 0 },
    profile.is_private ? [] : publicExport(profile.id),
  ]);
  const readable = isOwn || !profile.is_private || following.has(profile.id);

  return (
    <Container className={calendarView ? "max-w-none px-3 py-4 sm:px-4 sm:py-6" : "py-8 sm:py-12"}>
      <ReturnLink />
      <header className={calendarView ? "mb-4" : "mb-8"}>
        <div className="flex items-start gap-4 sm:gap-5">
          {profile.avatar_url ? (
            <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl sm:size-20">
              <Image src={profileMediaUrl(profile.avatar_url, 160)} alt="" fill unoptimized className="object-cover" sizes="80px" />
            </div>
          ) : (
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-surface text-xl text-accent sm:size-20">
              {profile.display_name.charAt(0)}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="page-title">{profile.display_name}</h1>
            <p className="mt-1 text-sm text-ink-muted">
              @{profile.slug} · {profile.is_private ? "Perfil privado" : "Perfil público"}
              {profile.profile_type !== "person" ? ` · ${profileTypeLabel(profile.profile_type)}` : ""}
              {readable && profile.public_location ? ` · ${profile.public_location}` : ""}
            </p>
            {readable && profile.bio && !calendarView ? <p className="mt-3 max-w-xl text-pretty text-ink-muted">{profile.bio}</p> : null}
            {readable && profile.allow_contact &&
            (profile.instagram_handle || profile.whatsapp_phone || profile.contact_email) ? (
              <div className="mt-4">
                <ContactLinks
                  contact={{
                    allowContact: profile.allow_contact,
                    instagram: profile.instagram_handle,
                    whatsapp: profile.whatsapp_phone,
                    email: profile.contact_email,
                  }}
                  message={`Hola ${profile.display_name}! Te escribo desde Agenda Social`}
                  emailSubject={`Consulta para ${profile.display_name}`}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {isOwn ? (
            <>
              <Link href="/settings" className="btn-secondary">
                Editar perfil
              </Link>
              <Link href="/agentes" className="btn-secondary">
                Llevá la agenda a tu agente
              </Link>
            </>
          ) : (
            <FollowButton
              profileId={profile.id}
              agendaSlug={agendaSlug}
              initialFollowing={following.has(profile.id)}
              initialPending={pending.has(profile.id)}
              displayName={profile.display_name}
              isPrivate={profile.is_private}
              loggedIn={Boolean(user)}
              origen="perfil"
            />
          )}
          <ShareBar
            title={profile.display_name}
            path={`/a/${agendaSlug}`}
            events={events}
            label={isOwn ? "Compartir mi perfil" : "Compartir"}
            primary={isOwn}
          />
        </div>
        {isOwn ? (
          <p className="mt-3 max-w-xl text-sm text-ink-muted">
            Este enlace abre una muestra de tu perfil para que te sigan. Si es privado, solo se ven tu nombre y datos básicos.
          </p>
        ) : readable ? (
          <p className="mt-3 max-w-xl text-sm text-ink-muted">
            {following.has(profile.id)
              ? "Ya seguís este perfil. Sus planes también aparecen en Lo último."
              : "Seguí este perfil para ver sus planes en Lo último."}
          </p>
        ) : null}
        {isOwn && isAutoProfileSlug(profile.slug) ? (
          <IdentitySetup
            displayName={profile.display_name}
            slug={profile.slug}
            instagramHandle={profile.instagram_handle}
          />
        ) : null}
        {isOwn ? <ProfilePrivacy profileId={profile.id} isPrivate={profile.is_private} requestCount={count ?? 0} /> : null}
        {isOwn ? <CalendarSettings className="mt-6" /> : null}
      </header>

      {readable ? <SocialProfile profileId={profile.id} slug={profile.slug} name={profile.display_name} vista={vista} fecha={fecha} /> : (
        <div className="rounded-2xl border border-border px-6 py-12 text-center">
          <p className="text-pretty text-ink-muted">
            {pending.has(profile.id)
              ? "Vas a ver sus planes cuando acepte tu solicitud."
              : "Solicitá seguir a este perfil para ver sus planes y recomendaciones."}
          </p>
          <Link href="/explorar" className="btn-secondary mt-5">Explorar planes públicos</Link>
        </div>
      )}
    </Container>
  );
}
