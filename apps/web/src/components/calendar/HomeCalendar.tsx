"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { addDays, addMonths } from "date-fns";
import {
  Building2,
  Cake,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Lock,
  Rss,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { EventTile } from "@/components/calendar/EventTile";
import { DaySearchPanel } from "@/components/calendar/DaySearchPanel";
import { EventDetailOverlay } from "@/components/events/EventDetailOverlay";
import { GroupManager } from "@/components/social/Groups";
import { GoogleCalendarIcon } from "@/components/icons/GoogleCalendarIcon";
import {
  birthdayMatchesDay,
  eventDayKey,
  formatEventClock,
  formatMonthLabel,
  formatWeekdayLong,
  formatWeekdayShort,
  formatWeekLabel,
  monthGridDays,
  nameInitials,
  sameZonedMonth,
  startOfMonthZoned,
  startOfWeekMonday,
  weekDaysFrom,
  zonedDayKey,
} from "@/lib/dates";
import type { HomeCalendarEvent, HomePersonalEvent, NetworkBirthday } from "@/lib/types";
import {
  calendarExtraLayers,
  calendarExtrasKey,
  defaultLayers,
  inLayer,
  planMatchesLocation,
  resolveSocialLayers,
  socialLayersKey,
  zonePreferenceKey,
  type PlanGroup,
  type SocialDate,
} from "@/lib/social";
import { profileMediaUrl } from "@/lib/profile-media";
import { cn } from "@/lib/utils";
import { capaAnalytics, track, type AnalyticsOrigin } from "@/lib/analytics";
import type { AgendaPerson } from "@/lib/person-agenda";
import { agendaAttribution } from "@/lib/person-agenda";

type CalMode = "semana" | "mes";

const WEEKDAYS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
const SOCIAL_LAYER_IDS = ["mine", "following", "venues", "going", "suggested"];

type HomeCalendarProps = {
  events: SocialDate[];
  groups: PlanGroup[];
  personal: HomePersonalEvent[];
  birthdays: NetworkBirthday[];
  googleConnected: boolean;
  userId: string | null;
  initialMode?: CalMode;
  initialDay?: string;
  basePath?: string;
  person?: AgendaPerson | null;
  followIds?: string[];
  people?: { id: string; slug: string; name: string }[];
  origen?: AnalyticsOrigin;
};

function toTile(event: SocialDate, followIds: string[] = []): HomeCalendarEvent {
  const attribution = agendaAttribution(event, followIds);
  return {
    ...event,
    cover_image_url: profileMediaUrl(event.cover_image_url),
    place: [event.venue_name, event.zone ?? event.city].filter(Boolean).join(" · ") || null,
    price_label: event.is_free ? "gratis" : (event.price_label ?? null),
    is_free: Boolean(event.is_free),
    site_url: event.site_url ?? null,
    shared_by_name: attribution && attribution.id !== event.author_id ? attribution.name : null,
  };
}

type DayModel = {
  key: string;
  date: Date;
  num: string;
  weekday: string;
  weekdayShort: string;
  inMonth: boolean;
  events: HomeCalendarEvent[];
  slots: { time: string; events: HomeCalendarEvent[] }[];
  personal: HomePersonalEvent[];
  birthdays: NetworkBirthday[];
};

function slotsFor(events: HomeCalendarEvent[]) {
  const times: string[] = [];
  for (const event of events) {
    const time = formatEventClock(event.starts_at, event.timezone, event.all_day);
    if (!times.includes(time)) times.push(time);
  }
  return times.map((time) => ({
    time,
    events: events.filter(
      (event) => formatEventClock(event.starts_at, event.timezone, event.all_day) === time,
    ),
  }));
}

function readStringArray(key: string): string[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(saved) && saved.every((value) => typeof value === "string")) return saved;
  } catch {
    /* Layer preferences are optional. */
  }
  return null;
}

function isCalendarExtra(key: string) {
  return calendarExtraLayers.includes(key);
}

export function HomeCalendar({
  events,
  groups,
  personal,
  birthdays,
  googleConnected,
  userId,
  initialMode = "semana",
  initialDay,
  basePath = "/mi-agenda",
  person = null,
  followIds = [],
  people = [],
  origen = "calendario",
}: HomeCalendarProps) {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<CalMode>(initialMode);
  const [cursor, setCursor] = useState(() => (initialDay ? new Date(`${initialDay}T12:00`) : new Date()));
  const [focusDay, setFocusDay] = useState<string | null>(initialDay ?? null);
  const [openOccurrenceId, setOpenOccurrenceId] = useState<string | null>(null);
  const [layers, setLayers] = useState<string[]>(() => [...defaultLayers, ...calendarExtraLayers]);
  const [location, setLocation] = useState("");
  const guest = !userId || userId === "guest";
  const layersKey = socialLayersKey(guest ? null : userId);
  const extrasKey = guest || !userId ? "" : calendarExtrasKey(userId);
  const locationKey = zonePreferenceKey(guest ? null : userId);
  const groupIds = groups.map((group) => group.id).join(",");
  const scoped = Boolean(person);

  const layerOptions = [
    { key: "mine", label: "Mi agenda", icon: Heart },
    { key: "following", label: "Siguiendo", icon: Rss },
    { key: "venues", label: "Lugares que sigo", icon: Building2 },
    { key: "going", label: "Voy", icon: CheckCircle2 },
    { key: "suggested", label: "Sugeridos", icon: Sparkles },
    ...groups.map((group) => ({ key: group.id, label: group.name, icon: Users })),
    { key: "personal", label: "Personal", icon: Lock },
    { key: "fechas", label: "Fechas de mi red", icon: Cake },
  ];
  useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const id = search.get("e");
    if (id) setOpenOccurrenceId(id);
    if (scoped || guest) {
      setLayers([]);
      setLocation(search.get("zone")?.trim().slice(0, 120) ?? "");
      return;
    }
    const preferred = readStringArray(layersKey) ?? defaultLayers;
    const savedExtras = extrasKey ? readStringArray(extrasKey) : null;
    const extras = savedExtras
      ? calendarExtraLayers.filter((key) => savedExtras.includes(key))
      : [...calendarExtraLayers];
    const social = resolveSocialLayers({
      capas: search.get("capas"),
      grupo: search.get("grupo"),
      solo: search.get("solo"),
      desde: search.has("desde"),
      preferred,
      allowed: [...SOCIAL_LAYER_IDS, ...groupIds.split(",").filter(Boolean)],
    });
    setLayers([...social, ...extras]);
    try {
      const fromUrl = search.get("zone")?.trim().slice(0, 120) ?? "";
      const place = fromUrl || localStorage.getItem(locationKey) || localStorage.getItem("agenda:zone:guest") || "";
      setLocation(place);
    } catch {
      /* Zone preference is optional. */
    }
  }, [layersKey, extrasKey, locationKey, groupIds, scoped, guest]);

  const weekStart = useMemo(() => startOfWeekMonday(cursor), [cursor]);
  const monthStart = useMemo(() => startOfMonthZoned(cursor), [cursor]);
  const todayKey = zonedDayKey(new Date());

  const visibleEvents = useMemo(
    () =>
      (scoped || guest
        ? events.filter((event) => planMatchesLocation(event, location))
        : events.filter((event) => inLayer(event, layers) && planMatchesLocation(event, location, layers))
      ).map((event) => toTile(event, followIds)),
    [events, layers, location, scoped, guest, followIds],
  );
  const showPersonal = !scoped && !guest && layers.includes("personal");
  const showBirthdays = !scoped && !guest && layers.includes("fechas");
  const visiblePersonal = useMemo(() => (showPersonal ? personal : []), [showPersonal, personal]);
  const visibleBirthdays = useMemo(() => (showBirthdays ? birthdays : []), [showBirthdays, birthdays]);

  const weekDays = useMemo(() => {
    return weekDaysFrom(weekStart).map((date) => buildDay(date, monthStart, true, visibleEvents, visiblePersonal, visibleBirthdays));
  }, [weekStart, monthStart, visibleEvents, visiblePersonal, visibleBirthdays]);

  const monthDays = useMemo(() => {
    return monthGridDays(monthStart).map((date) =>
      buildDay(date, monthStart, false, visibleEvents, visiblePersonal, visibleBirthdays),
    );
  }, [monthStart, visibleEvents, visiblePersonal, visibleBirthdays]);

  const label = mode === "mes" ? formatMonthLabel(monthStart) : formatWeekLabel(weekStart);

  function goToday() {
    track(origen, "filtro", "fecha", { valor: "hoy" });
    setCursor(new Date());
    setFocusDay(null);
  }

  function goPrev() {
    track(origen, "cambiar", "periodo", { valor: "anterior" });
    setCursor((current) => (mode === "mes" ? addMonths(current, -1) : addDays(startOfWeekMonday(current), -7)));
    setFocusDay(null);
  }

  function goNext() {
    track(origen, "cambiar", "periodo", { valor: "siguiente" });
    setCursor((current) => (mode === "mes" ? addMonths(current, 1) : addDays(startOfWeekMonday(current), 7)));
    setFocusDay(null);
  }

  function vistaHref(vista: "lista" | "semana" | "mes") {
    const query = new URLSearchParams(params.toString());
    query.set("vista", vista);
    if (!scoped && !guest) {
      const social = layers.filter((value) => !isCalendarExtra(value));
      query.set("capas", social.join(","));
    }
    if (guest) query.delete("capas");
    query.delete("grupo");
    query.delete("solo");
    query.delete("desde");
    return `${basePath}?${query.toString()}`;
  }

  function selectMode(next: CalMode) {
    setMode(next);
    router.replace(vistaHref(next), { scroll: false });
  }

  function toggleLayer(key: string) {
    setLayers((current) => {
      const active = !current.includes(key);
      track("calendario", "filtro", capaAnalytics(key), { valor: active ? "activar" : "desactivar" });
      const next = active ? [...current, key] : current.filter((value) => value !== key);
      const extras = next.filter(isCalendarExtra);
      const social = next.filter((value) => !isCalendarExtra(value));
      try {
        localStorage.setItem(extrasKey, JSON.stringify(extras));
        if (!isCalendarExtra(key)) localStorage.setItem(layersKey, JSON.stringify(social));
      } catch {
        /* Layer preferences are optional. */
      }
      if (!isCalendarExtra(key)) {
        const query = new URLSearchParams(window.location.search);
        query.set("capas", social.join(","));
        query.delete("grupo");
        query.delete("solo");
        query.delete("desde");
        window.history.replaceState(null, "", `/mi-agenda?${query.toString()}`);
      }
      return next;
    });
  }

  function toggleFocus(dayKey: string) {
    setFocusDay((current) => (current === dayKey ? null : dayKey));
  }

  const weekCols = focusDay
    ? weekDays.map((day) => (day.key === focusDay ? "minmax(18rem,2.6fr)" : "minmax(9.5rem,0.85fr)")).join(" ")
    : "repeat(7, minmax(8.75rem, 1fr))";

  return (
    <>
    <div className={`flex flex-col px-3 pb-3 pt-2 sm:px-4 ${scoped ? "h-[calc(100dvh-11rem-env(safe-area-inset-top))]" : "h-[calc(100dvh-3.5rem-env(safe-area-inset-top))]"}`}>
      {person ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
          <p className="text-sm text-ink">
            Agenda de <span className="font-medium">{person.name}</span>
          </p>
          {basePath === "/mi-agenda" ? (
            <Link href="/mi-agenda" className="text-sm text-accent">
              Volver a tus agendas
            </Link>
          ) : null}
        </div>
      ) : params.has("desde") ? (
        <Link href={wallReturnHref(params)} className="mb-2 block px-0.5 text-sm text-accent">
          Volver a lo último
        </Link>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 px-0.5 pb-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={goPrev} className="btn-ghost-cal shrink-0" aria-label="Anterior">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <p className="w-[15.5rem] shrink-0 text-center text-sm font-medium tabular-nums text-ink sm:w-[17.5rem]">
            {label}
          </p>
          <button type="button" onClick={goNext} className="btn-ghost-cal shrink-0" aria-label="Siguiente">
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={goToday} className="ml-1 shrink-0 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-white/[0.05] hover:text-ink">
            Hoy
          </button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {!scoped && googleConnected ? (
            <span className="hidden items-center gap-1.5 text-[11px] text-ink-faint sm:inline-flex">
              <GoogleCalendarIcon className="size-3.5" />
              Conectado
            </span>
          ) : !scoped && !guest ? (
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-[11px] text-ink-muted hover:text-ink"
            >
              <GoogleCalendarIcon className="size-3.5" />
              <span className="hidden sm:inline">Conectar Google</span>
            </Link>
          ) : null}
          <div className="seg" role="radiogroup" aria-label="Vista de calendario">
            <ModeButton current={mode} value="semana" origen={origen} onSelect={selectMode}>
              Semana
            </ModeButton>
            <ModeButton current={mode} value="mes" origen={origen} onSelect={selectMode}>
              Mes
            </ModeButton>
            <Link href={vistaHref("lista")} className="seg-opt" onClick={() => track(origen, "cambiar", "vista", { valor: "lista" })}>
              Lista
            </Link>
          </div>
        </div>
      </div>

      {!scoped && !guest ? <div className="flex flex-wrap items-center gap-1.5 px-0.5 pb-2">
        {layerOptions.map(({ key, label: layerLabel, icon: Icon }) => {
          const on = layers.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => toggleLayer(key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]",
                on
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-border text-ink-faint hover:text-ink-muted",
              )}
            >
              <Icon className="size-3" aria-hidden />
              {layerLabel}
            </button>
          );
        })}
        {people.map((followed) => (
          <Link
            key={followed.id}
            href={`${basePath}?vista=${mode}&persona=${followed.slug}`}
            className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-[11px] text-ink-faint hover:text-ink-muted"
            onClick={() => track(origen, "filtro", "persona", { valor: "aislar" })}
          >
            {followed.name}
          </Link>
        ))}
        <div className="ml-auto">
          <GroupManager groups={groups} />
        </div>
      </div> : null}

      {mode === "semana" ? (
        <div className="cal-week min-h-0 flex-1 overflow-x-auto overflow-y-hidden" style={{ gridTemplateColumns: weekCols }}>
          {weekDays.map((day) => {
            const focused = focusDay === day.key;
            const compact = Boolean(focusDay) && !focused;
            const empty = day.slots.length === 0;
            const headColor =
              focused || day.key === todayKey
                ? "text-accent"
                : day.slots.length + day.personal.length + day.birthdays.length > 0
                  ? "text-ink"
                  : "text-ink-faint";

            return (
              <section key={day.key} className="flex min-w-0 flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleFocus(day.key)}
                  className="flex items-baseline gap-1.5 px-0.5 text-left"
                  aria-expanded={focused}
                  aria-label={`${formatWeekdayLong(day.date)} ${day.num}`}
                >
                  <span className={cn("text-[17px] font-medium tabular-nums", headColor)}>{day.num}</span>
                  <span className="text-[11px] uppercase text-ink-faint">{day.weekday}</span>
                  {focused ? (
                    <span className="ml-auto text-[11px] text-accent">cerrar</span>
                  ) : (
                    <span className="ml-auto text-[11px] tabular-nums text-ink-faint">
                      {day.slots.reduce((count, slot) => count + slot.events.length, 0) || ""}
                    </span>
                  )}
                </button>

                {day.birthdays.map((birthday) => (
                  <div
                    key={birthday.profile_id}
                    className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-2 py-1"
                  >
                    <Cake className="size-3 shrink-0 text-ink-faint" aria-hidden />
                    <span className="truncate text-[11px] text-ink-muted">
                      {nameInitials(birthday.display_name)} · {birthday.display_name}
                    </span>
                  </div>
                ))}

                {day.personal.map((item) => (
                  <Link
                    key={item.occurrence_id}
                    href={`/e/${item.occurrence_id}`}
                    className="flex items-center gap-1.5 rounded-md border-l-2 border-ink-faint bg-surface px-2 py-1"
                    onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      event.preventDefault();
                      track("calendario", "abrir", "plan", { ocurrencia: item.occurrence_id, valor: "personal" });
                      setOpenOccurrenceId(item.occurrence_id);
                    }}
                  >
                    <Lock className="size-3 shrink-0 text-ink-faint" aria-hidden />
                    <span className="text-[11px] tabular-nums text-ink-muted">
                      {formatEventClock(item.starts_at, item.timezone, item.all_day)}
                    </span>
                    <span className="truncate text-[11px] text-ink">{item.title}</span>
                  </Link>
                ))}

                <div
                  className={cn(
                    "daybody flex min-h-0 flex-1 flex-col gap-1.5",
                    focused && "focusday",
                    compact && "compact",
                  )}
                >
                  {empty && !focused ? (
                    <button
                      type="button"
                      onClick={() => toggleFocus(day.key)}
                      className="emptyday flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-3"
                    >
                      <span className="flex size-7 items-center justify-center rounded-full border border-border">
                        <Search className="size-3.5 text-ink-muted" aria-hidden />
                      </span>
                      <span className="text-center text-[11px] leading-snug text-ink-faint">
                        Nada agendado
                      </span>
                    </button>
                  ) : null}

                  {day.slots.map((slot) => (
                    <div key={slot.time} className="slot flex min-h-0 flex-none items-start gap-1.5">
                      {slot.events.map((event) => (
                        <EventTile
                          key={event.occurrence_id}
                          event={event}
                          compact={compact}
                          origen={origen}
                          onOpen={setOpenOccurrenceId}
                        />
                      ))}
                    </div>
                  ))}

                  {focused ? (
                    <DaySearchPanel
                      dayKey={day.key}
                      label={`${day.weekdayShort} ${day.num}`}
                      fill={empty}
                      allowCreate={!guest && (!scoped || person?.id === userId)}
                    />
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-x-auto">
          <div className="grid min-w-[36rem] grid-cols-7 gap-1.5">
            {WEEKDAYS.map((day) => (
              <div key={day} className="px-0.5 text-[10px] uppercase text-ink-faint">
                {day}
              </div>
            ))}
          </div>
          <div
            className="grid min-h-0 min-w-[36rem] flex-1 grid-cols-7 gap-1.5"
            style={{ gridTemplateRows: `repeat(${Math.ceil(monthDays.length / 7)}, minmax(0, 1fr))` }}
          >
            {monthDays.map((day) => (
              <div
                key={day.key}
                className={cn(
                  "flex min-h-0 min-w-0 flex-col gap-0.5 rounded-md p-1",
                  day.key === todayKey && "bg-accent-soft",
                  !day.inMonth && "opacity-40",
                )}
              >
                <span
                  className={cn(
                    "px-0.5 text-[11px] tabular-nums",
                    day.key === todayKey ? "text-accent" : "text-ink-muted",
                  )}
                >
                  {day.num}
                </span>
                <div className="flex min-h-0 flex-1 flex-col gap-0.5">
                  {day.slots.map((slot) => (
                    <div key={slot.time} className="flex min-h-0 flex-1 gap-0.5">
                      {slot.events.map((event) => (
                        <EventTile
                          key={event.occurrence_id}
                          event={event}
                          month
                          origen={origen}
                          onOpen={setOpenOccurrenceId}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
    {openOccurrenceId ? (
      <EventDetailOverlay
        occurrenceId={openOccurrenceId}
        onDismiss={() => setOpenOccurrenceId(null)}
      />
    ) : null}
    </>
  );
}

function wallReturnHref(params: URLSearchParams) {
  const query = new URLSearchParams();
  for (const key of ["rango", "fecha", "zone"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  return query.size ? `/?${query}` : "/";
}

function ModeButton({
  current,
  value,
  origen,
  onSelect,
  children,
}: {
  current: CalMode;
  value: CalMode;
  origen: AnalyticsOrigin;
  onSelect: (value: CalMode) => void;
  children: React.ReactNode;
}) {
  const selected = current === value;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={cn("seg-opt", selected && "seg-opt-on")}
      onClick={() => {
        track(origen, "cambiar", "vista", { valor: value });
        onSelect(value);
      }}
    >
      {children}
    </button>
  );
}

function buildDay(
  date: Date,
  monthStart: Date,
  longWeekday: boolean,
  events: HomeCalendarEvent[],
  personal: HomePersonalEvent[],
  birthdays: NetworkBirthday[],
): DayModel {
  const key = zonedDayKey(date);
  return {
    key,
    date,
    num: key.slice(8).replace(/^0/, ""),
    weekday: longWeekday ? formatWeekdayLong(date) : formatWeekdayShort(date),
    weekdayShort: formatWeekdayShort(date),
    inMonth: sameZonedMonth(date, monthStart),
    events: events.filter((event) => eventDayKey(event.starts_at, event.timezone) === key),
    slots: slotsFor(events.filter((event) => eventDayKey(event.starts_at, event.timezone) === key)),
    personal: personal.filter((item) => eventDayKey(item.starts_at, item.timezone) === key),
    birthdays: birthdays.filter((item) => birthdayMatchesDay(item.birthday_month, item.birthday_day, key)),
  };
}
