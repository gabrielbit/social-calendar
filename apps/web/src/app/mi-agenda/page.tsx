import { notFound } from "next/navigation";
import { HomeCalendar } from "@/components/calendar/HomeCalendar";
import { SocialBoard } from "@/components/social/SocialBoard";
import { getCalendarExtras } from "@/lib/queries";
import { getChanges, getSocialData } from "@/lib/social-queries";
import { readProfile, relationships } from "@/lib/profile-queries";
import { parsePersonSlug } from "@/lib/person-agenda";
import { parseDay, parseVista } from "@/lib/view-url";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Calendario" };

type Props = { searchParams: Promise<{ vista?: string; fecha?: string; persona?: string }> };

export default async function CalendarPage({ searchParams }: Props) {
  const { vista, fecha, persona } = await searchParams;
  const slug = parsePersonSlug(persona);
  const profile = slug ? await readProfile(slug) : null;
  if (slug && !profile) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const following = profile && user && user.id !== profile.id
    ? (await relationships(user.id, [profile.id])).following.has(profile.id)
    : false;
  const readable = !profile || user?.id === profile.id || !profile.is_private || following;
  if (profile && !readable) {
    return (
      <SocialBoard
        audience={{ id: user?.id ?? null, name: "", private: true, groups: [], follows: [], people: [], places: [], venueFollows: [], connected: false, syncGoing: false }}
        events={[]}
        changes={[]}
        now={new Date().toISOString()}
        calendar
        person={{ id: profile.id, slug: profile.slug, name: profile.display_name }}
      />
    );
  }
  const person = profile
    ? { id: profile.id, slug: profile.slug, name: profile.display_name }
    : null;

  const [data, changes] = await Promise.all([
    getSocialData({ includePast: true, profileId: person?.id }),
    getChanges(),
  ]);
  const mode = parseVista(vista);
  const guest = !data.audience.id;
  if (mode === "lista" || (!mode && guest)) {
    return <SocialBoard {...data} changes={changes} now={new Date().toISOString()} calendar person={person} />;
  }
  const extras = person || guest ? { personal: [], birthdays: [] } : await getCalendarExtras(data.audience.id!);
  const day = parseDay(fecha);
  const ownSlug = !person && user
    ? (await supabase.from("profiles_public").select("slug").eq("id", user.id).maybeSingle()).data?.slug
    : null;
  return (
    <HomeCalendar
      key={`${mode ?? "semana"}-${day ?? ""}-${person?.id ?? "all"}`}
      events={data.events}
      groups={person || guest ? [] : data.audience.groups}
      personal={extras.personal}
      birthdays={extras.birthdays}
      googleConnected={person || guest ? false : data.audience.connected}
      profilePath={ownSlug ? `/a/${ownSlug}` : "/settings"}
      userId={data.audience.id}
      initialMode={mode === "mes" ? "mes" : "semana"}
      initialDay={day}
      person={person}
      followIds={data.audience.follows}
      people={person || guest ? [] : data.audience.people}
    />
  );
}
