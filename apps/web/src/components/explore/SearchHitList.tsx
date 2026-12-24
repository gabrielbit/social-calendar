import { TrackLink } from "@/components/analytics/TrackLink";
import { EventPlace } from "@/components/venues/EventPlace";
import { PersonChip } from "@/components/agenda/PersonChip";
import { formatEventClock, formatEventDate } from "@/lib/dates";
import type { ExploreResult } from "@/lib/types";

export function SearchHitList({
  events,
  empty,
}: {
  events: ExploreResult[];
  empty?: React.ReactNode;
}) {
  if (events.length === 0) return <>{empty}</>;

  return (
    <ol className="space-y-5">
      {events.map((event) => {
        const href = `/e/${event.occurrence_id}`;
        const clock = formatEventClock(event.starts_at, event.timezone, event.all_day);
        return (
          <li key={event.occurrence_id} className="rounded-2xl border border-border p-4">
            <p className="text-xs font-medium text-accent">
              <time dateTime={event.starts_at}>
                {formatEventDate(event.starts_at, event.timezone)} · {clock}
              </time>
            </p>
            <h3 className="mt-1 text-base font-medium text-pretty">
              <TrackLink
                href={href}
                origen="explorar"
                accion="abrir"
                objeto="plan"
                params={{ ocurrencia: event.occurrence_id }}
                className="text-ink hover:text-white"
              >
                {event.title}
              </TrackLink>
            </h3>
            {event.venue_name || event.zone ? (
              <p className="mt-0.5 text-sm text-ink-muted">
                <EventPlace event={event} origen="explorar" params={{ ocurrencia: event.occurrence_id }} />
              </p>
            ) : null}
            <p className="mt-0.5 truncate text-sm text-ink-muted">
              <PersonChip slug={event.author_slug} name={event.author_name} origen="explorar" prefix="Publicó" />
            </p>
            {event.memory_label ? (
              <p className="mt-2 text-xs text-accent">{event.memory_label}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
