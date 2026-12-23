import Link from "next/link";
import { getSocialData } from "@/lib/social-queries";
import { collapseRecurringPlans } from "@/lib/social";
import { EventDayList } from "@/components/events/EventDayList";
import { HomeCalendar } from "@/components/calendar/HomeCalendar";
import { AgendaVistaSwitch } from "@/components/agenda/AgendaVistaSwitch";
import { eventDayKey } from "@/lib/dates";
import { parseAgendaDay, parseAgendaVista, type AgendaVista } from "@/lib/person-agenda";

export async function SocialProfile({
  profileId,
  slug,
  name,
  vista,
  fecha,
}: {
  profileId: string;
  slug: string;
  name: string;
  vista?: string;
  fecha?: string;
}) {
  const mode = parseAgendaVista(vista);
  const day = parseAgendaDay(fecha);
  const { events, audience } = await getSocialData({
    profileId,
    includePast: mode !== "lista",
  });
  const person = { id: profileId, slug, name };

  if (mode === "lista") {
    const visible = collapseRecurringPlans(
      day ? events.filter((event) => eventDayKey(event.starts_at, event.timezone) === day) : events,
    );
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AgendaVistaSwitch slug={slug} current="lista" fecha={day} />
          {day ? (
            <Link href={`/a/${slug}`} className="text-sm text-accent">
              Ver todos
            </Link>
          ) : null}
        </div>
        {day ? (
          <p className="text-sm text-ink-muted">
            Planes del{" "}
            {new Intl.DateTimeFormat("es-AR", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }).format(new Date(`${day}T12:00:00`))}
          </p>
        ) : null}
        <EventDayList
          events={visible}
          audience={audience}
          profileId={profileId}
          empty={
            <div className="card space-y-4 text-sm text-ink-muted">
              <p>
                {day
                  ? `${name} no tiene planes en esta fecha.`
                  : "Todavía no hay planes publicados para las próximas fechas."}
              </p>
              {audience.id === profileId ? (
                <div className="flex flex-wrap gap-2">
                  <Link href="/events/new" className="btn-primary">
                    Publicar un plan
                  </Link>
                  <Link href="/explorar" className="btn-secondary">
                    Buscar para recomendar
                  </Link>
                </div>
              ) : day ? (
                <Link href={`/a/${slug}`} className="btn-secondary">
                  Ver todos los planes
                </Link>
              ) : null}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <HomeCalendar
      key={`${mode}-${day ?? ""}`}
      events={events}
      groups={[]}
      personal={[]}
      birthdays={[]}
      googleConnected={false}
      userId={audience.id ?? "guest"}
      initialMode={mode}
      initialDay={day}
      basePath={`/a/${slug}`}
      person={person}
      followIds={audience.follows}
      origen="perfil"
    />
  );
}

export type { AgendaVista };
