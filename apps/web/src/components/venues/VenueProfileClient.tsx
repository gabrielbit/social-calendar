"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { addDays, addMonths, eachDayOfInterval, isSameMonth } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import { EventTile } from "@/components/calendar/EventTile";
import {
  eventDayKey,
  formatEventClock,
  formatEventDate,
  formatMonthLabel,
  startOfMonthZoned,
  startOfWeekMonday,
  zonedDayKey,
} from "@/lib/dates";
import { profileMediaUrl } from "@/lib/profile-media";
import type { HomeCalendarEvent } from "@/lib/types";
import type { VenueProfileEvent } from "@/lib/venue-queries";
import { cn } from "@/lib/utils";
import { TrackLink } from "@/components/analytics/TrackLink";

const WEEKDAYS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

type VenueProfileClientProps = {
  slug: string;
  venueName: string;
  events: VenueProfileEvent[];
};

function toTile(event: VenueProfileEvent, venueName: string): HomeCalendarEvent {
  return {
    occurrence_id: event.occurrence_id,
    title: event.title,
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    all_day: event.all_day,
    timezone: event.timezone,
    cover_image_url: profileMediaUrl(event.cover_image_url),
    author_slug: event.author_slug,
    author_name: event.author_name,
    zone: null,
    tag_slugs: [],
    venue_name: venueName,
    place: venueName,
    price_label: null,
    is_free: false,
    site_url: null,
    going: false,
  };
}

export function VenueProfileClient({ slug, venueName, events }: VenueProfileClientProps) {
  const [tab, setTab] = useState<"proximos" | "calendario">("proximos");
  const [monthCursor, setMonthCursor] = useState(() => startOfMonthZoned(new Date()));

  const upcoming = useMemo(() => {
    const now = Date.now();
    return events.filter((e) => Date.parse(e.ends_at) > now);
  }, [events]);

  const byDay = useMemo(() => {
    const map = new Map<string, HomeCalendarEvent[]>();
    for (const event of events) {
      const key = eventDayKey(event.starts_at, event.timezone);
      const list = map.get(key) ?? [];
      list.push(toTile(event, venueName));
      map.set(key, list);
    }
    return map;
  }, [events, venueName]);

  const calendarDays = useMemo(() => {
    const first = startOfMonthZoned(monthCursor);
    const gridStart = startOfWeekMonday(first);
    const gridEnd = addDays(gridStart, 41);
    return eachDayOfInterval({ start: gridStart, end: gridEnd }).map((date) => {
      const key = zonedDayKey(date);
      return {
        key,
        date,
        num: String(date.getDate()),
        inMonth: isSameMonth(date, first),
        events: byDay.get(key) ?? [],
      };
    });
  }, [monthCursor, byDay]);

  const todayKey = zonedDayKey(new Date());
  const returnParam = encodeURIComponent(`/l/${slug}`);

  return (
    <div>
      <div className="mb-6 flex items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setTab("proximos")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors",
            tab === "proximos"
              ? "bg-accent-soft text-accent"
              : "text-ink-muted hover:text-ink",
          )}
        >
          <List className="size-4" aria-hidden />
          Próximos ({upcoming.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("calendario")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors",
            tab === "calendario"
              ? "bg-accent-soft text-accent"
              : "text-ink-muted hover:text-ink",
          )}
        >
          <CalendarDays className="size-4" aria-hidden />
          Calendario
        </button>
      </div>

      {tab === "proximos" ? (
        upcoming.length === 0 ? (
          <div className="rounded-2xl border border-border px-6 py-12 text-center">
            <p className="text-pretty text-ink-muted">
              Todavía no hay próximos eventos publicados en {venueName}.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-surface/40">
            {upcoming.map((event) => {
              const dateLabel = formatEventDate(event.starts_at, event.timezone, event.all_day);
              const timeLabel = event.all_day
                ? "Todo el día"
                : formatEventClock(event.starts_at, event.timezone);
              const cover = profileMediaUrl(event.cover_image_url);
              return (
                <li key={event.occurrence_id} className="p-4">
                  <div className="flex items-start gap-4">
                    <TrackLink
                      href={`/e/${event.occurrence_id}?volver=${returnParam}`}
                      origen="lugar"
                      accion="abrir"
                      objeto="plan"
                      params={{ ocurrencia: event.occurrence_id }}
                      className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-surface sm:size-20"
                    >
                      {cover ? (
                        <Image
                          src={cover}
                          alt=""
                          fill
                          unoptimized
                          sizes="80px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-lg font-medium text-accent">
                          {event.title.charAt(0)}
                        </div>
                      )}
                    </TrackLink>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-accent-300">
                        {dateLabel} · {timeLabel}
                      </p>
                      <TrackLink
                        href={`/e/${event.occurrence_id}?volver=${returnParam}`}
                        origen="lugar"
                        accion="abrir"
                        objeto="plan"
                        params={{ ocurrencia: event.occurrence_id }}
                        className="mt-0.5 block text-base font-medium text-ink hover:text-accent-300"
                      >
                        {event.title}
                      </TrackLink>
                      <p className="mt-1 text-xs text-ink-muted">
                        Publicado por{" "}
                        <Link href={`/a/${event.author_slug}`} className="hover:text-ink">
                          {event.author_name}
                        </Link>
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <div>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-medium capitalize text-ink">
              {formatMonthLabel(monthCursor)}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5"
                aria-label="Mes anterior"
                onClick={() => setMonthCursor((d) => addMonths(d, -1))}
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={() => setMonthCursor(startOfMonthZoned(new Date()))}
              >
                Hoy
              </button>
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5"
                aria-label="Mes siguiente"
                onClick={() => setMonthCursor((d) => addMonths(d, 1))}
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium uppercase tracking-wide text-ink-faint">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-1.5">
                {day}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {calendarDays.map((day) => (
              <div
                key={day.key}
                className={cn(
                  "min-h-24 rounded-xl border border-border/70 p-1.5",
                  day.inMonth ? "bg-surface/40" : "bg-surface/15 opacity-50",
                  day.key === todayKey && "border-accent/60",
                )}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-full text-xs",
                      day.key === todayKey ? "bg-accent text-black font-medium" : "text-ink-muted",
                    )}
                  >
                    {day.num}
                  </span>
                </div>
                <div className="space-y-1">
                  {day.events.map((event) => (
                    <EventTile
                      origen="lugar"
                      key={event.occurrence_id}
                      event={event}
                      month
                      compact
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
