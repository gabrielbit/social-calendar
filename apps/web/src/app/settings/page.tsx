import { redirect } from "next/navigation";
import Link from "next/link";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { McpConnections } from "@/components/settings/McpConnections";
import { CalendarSettings } from "@/components/settings/CalendarOffer";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { VenueCard } from "@/components/venues/VenueCard";
import { createClient } from "@/lib/supabase/server";
import { readOwnVenues } from "@/lib/venue-queries";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login?next=/settings");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select(
      "display_name, slug, avatar_url, bio, birthday_month, birthday_day, birthday_visibility, public_location, instagram_handle, whatsapp_phone, contact_email, allow_contact",
    )
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw new Error("No se pudo cargar tu perfil.");
  if (!profile) redirect("/onboarding?next=/settings");

  const { data: prefs } = await supabase
    .from("user_preferences")
    .select("home_zone, notify_email, notify_birthdays, agent_provider")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: calendarConn } = await supabase
    .from("calendar_connections")
    .select("status")
    .eq("user_id", user.id)
    .eq("provider", "google")
    .maybeSingle();

  const { data: entitlement } = await supabase
    .from("agent_entitlements")
    .select("enabled")
    .eq("user_id", user.id)
    .maybeSingle();

  const venues = await readOwnVenues(user.id);

  return (
    <Container className="py-10 sm:py-14">
      <div className="mx-auto max-w-lg">
        <PageHeader title="Ajustes" description="Perfil, cumpleaños y preferencias." />

        <SettingsForm
          profile={profile ?? undefined}
          prefs={prefs ?? undefined}
          googleConnected={calendarConn?.status === "active"}
          agentEnabled={Boolean(entitlement?.enabled)}
        />

        {venues.length > 0 ? (
          <section className="mt-8" aria-labelledby="tus-lugares">
            <h2 id="tus-lugares" className="text-lg font-medium text-ink">Tus lugares</h2>
            <p className="mt-1 text-pretty text-sm text-ink-muted">
              Entrá al perfil para cambiar la portada, la ubicación, las redes y el contacto.
            </p>
            <ul className="mt-4 space-y-2">
              {venues.map((venue) => (
                <li key={venue.id}>
                  <VenueCard venue={venue} origen="ajustes" />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <CalendarSettings className="mt-8" />

        <McpConnections />

        <section className="mt-8">
          <Link href="/settings/import" className="btn-secondary">
            Importar eventos (ICS / flyer)
          </Link>
        </section>
      </div>
    </Container>
  );
}
