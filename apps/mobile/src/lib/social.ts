import { addDays, startOfDay, startOfWeek } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import type { SocialDate } from "./types";

export const ranges = {
  todo: "Próximos",
  hoy: "Hoy",
  semana: "Esta semana",
  finde: "Este finde",
  proxima: "Próxima semana",
} as const;

export type PlanRange = keyof typeof ranges;
export const defaultLayers = ["mine", "following", "suggested"];

export function dateWindow(now: Date, range: PlanRange, zone: string) {
  const local = toZonedTime(now, zone);
  const monday = startOfWeek(local, { weekStartsOn: 1 });
  const boundary = (offset: number) => fromZonedTime(addDays(monday, offset), zone);
  const weekend = boundary(4);
  const start = range === "proxima" ? boundary(7) : range === "finde" && weekend > now ? weekend : now;
  const end =
    range === "todo"
      ? null
      : range === "hoy"
        ? fromZonedTime(addDays(startOfDay(local), 1), zone)
        : boundary(range === "proxima" ? 14 : 7);
  return { start, end };
}

export function inLayer(event: SocialDate, layers: string[]) {
  return (
    (layers.includes("mine") && (event.saved || event.own)) ||
    (layers.includes("going") && event.going) ||
    (layers.includes("following") && event.following) ||
    (layers.includes("suggested") && event.suggested) ||
    event.contributions.some((contribution) => layers.includes(contribution.group_id))
  );
}

export function filterPlans(
  events: SocialDate[],
  opts: {
    range: PlanRange;
    now: Date;
    zone: string;
    location: string;
    layers?: string[];
    day?: string;
  },
) {
  const { start, end } = dateWindow(opts.now, opts.range, opts.zone);
  const day = opts.day && fromZonedTime(`${opts.day}T00:00`, opts.zone);
  const nextDay = day && fromZonedTime(addDays(toZonedTime(day, opts.zone), 1), opts.zone);
  const location = opts.location.trim().toLocaleLowerCase("es");
  return events
    .filter((event) => {
      if (opts.layers && !inLayer(event, opts.layers)) return false;
      const begins = new Date(event.starts_at);
      const ends = new Date(event.ends_at);
      if (day && nextDay ? ends <= day || begins >= nextDay : ends <= start || (end && begins >= end)) return false;
      return (
        !location ||
        !event.suggested ||
        (opts.layers && inLayer(event, opts.layers.filter((layer) => layer !== "suggested"))) ||
        [event.zone, event.city, event.venue_name].some((value) => value?.toLocaleLowerCase("es").includes(location))
      );
    })
    .sort((a, b) =>
      opts.layers
        ? Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.occurrence_id.localeCompare(b.occurrence_id)
        : Date.parse(b.activity_at) - Date.parse(a.activity_at) ||
          Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
          a.occurrence_id.localeCompare(b.occurrence_id),
    );
}

export function collapseRecurringPlans(events: SocialDate[], calendar = false) {
  if (calendar) return events;
  const groups = new Map<string, SocialDate[]>();
  for (const event of events) {
    const key = event.event_id || event.occurrence_id;
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }
  return [...groups.values()]
    .map((list) => {
      const next = [...list].sort(
        (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.occurrence_id.localeCompare(b.occurrence_id),
      )[0]!;
      const activity_at = list.reduce(
        (latest, event) => (Date.parse(event.activity_at) > Date.parse(latest) ? event.activity_at : latest),
        next.activity_at,
      );
      return { ...next, activity_at };
    })
    .sort(
      (a, b) =>
        Date.parse(b.activity_at) - Date.parse(a.activity_at) ||
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.occurrence_id.localeCompare(b.occurrence_id),
    );
}
