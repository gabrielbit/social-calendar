import { formatInTimeZone } from "date-fns-tz";
import { es } from "date-fns/locale";
import { DEFAULT_TIMEZONE } from "./config";

export function deviceZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
}

export function formatEventDate(iso: string, timezone = DEFAULT_TIMEZONE) {
  return formatInTimeZone(new Date(iso), timezone, "EEEE d 'de' MMMM", { locale: es });
}

export function formatEventClock(iso: string, timezone = DEFAULT_TIMEZONE, allDay = false) {
  if (allDay) return "Todo el día";
  return formatInTimeZone(new Date(iso), timezone, "HH:mm", { locale: es });
}

export function formatEventTime(startsAt: string, endsAt: string, timezone = DEFAULT_TIMEZONE, allDay = false) {
  if (allDay) return "Todo el día";
  const start = formatInTimeZone(new Date(startsAt), timezone, "HH:mm", { locale: es });
  const end = formatInTimeZone(new Date(endsAt), timezone, "HH:mm", { locale: es });
  return `${start} – ${end}`;
}

export function eventDayKey(iso: string, timezone = DEFAULT_TIMEZONE) {
  return formatInTimeZone(new Date(iso), timezone, "yyyy-MM-dd");
}

export function formatDayHeading(iso: string, timezone = DEFAULT_TIMEZONE) {
  const label = formatInTimeZone(new Date(iso), timezone, "EEEE d 'de' MMMM", { locale: es });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatRangeLabel(start: Date, end: Date, zone: string) {
  const fmt = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: zone });
  return `${fmt.format(start)} – ${fmt.format(new Date(+end - 1))}`;
}

export function groupByDay<T extends { starts_at: string; timezone: string }>(events: T[]) {
  const map = new Map<string, T[]>();
  for (const event of events) {
    const key = eventDayKey(event.starts_at, event.timezone);
    const list = map.get(key) ?? [];
    list.push(event);
    map.set(key, list);
  }
  return [...map.entries()].map(([key, group]) => ({
    key,
    label: formatDayHeading(group[0]!.starts_at, group[0]!.timezone),
    events: group,
  }));
}

export function localInputValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseLocalInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
}
