import { DEFAULT_TIMEZONE } from "./schemas.js";

export type OccurrenceSeed = {
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  timezone: string;
  isException?: boolean;
  cancelled?: boolean;
};

/** Resolve Feb 29 birthday to Feb 28 in non-leap years. */
export function resolveBirthdayDate(year: number, month: number, day: number): Date {
  if (month === 2 && day === 29 && !isLeapYear(year)) {
    return new Date(Date.UTC(year, 1, 28));
  }
  return new Date(Date.UTC(year, month - 1, day));
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Expand a simple RRULE (FREQ=DAILY|WEEKLY|MONTHLY) into occurrence seeds.
 * Full RRULE library can replace this later; covers MVP weekly/daily cases.
 */
export function expandRrule(opts: {
  startsAt: Date;
  endsAt: Date;
  rrule: string | null | undefined;
  horizonEnd: Date;
  allDay?: boolean;
  timezone?: string;
}): OccurrenceSeed[] {
  const {
    startsAt,
    endsAt,
    rrule,
    horizonEnd,
    allDay = false,
    timezone = DEFAULT_TIMEZONE,
  } = opts;
  const durationMs = Math.max(0, endsAt.getTime() - startsAt.getTime());

  if (!rrule) {
    return [{ startsAt, endsAt, allDay, timezone }];
  }

  const freq = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule)?.[1]?.toUpperCase();
  const interval = Number(/INTERVAL=(\d+)/i.exec(rrule)?.[1] ?? 1);
  const count = Number(/COUNT=(\d+)/i.exec(rrule)?.[1] ?? 0);
  const untilMatch = /UNTIL=(\d{8}(T\d{6}Z)?)/i.exec(rrule)?.[1];
  let until = horizonEnd;
  if (untilMatch) {
    const parsed = parseIcsDate(untilMatch);
    if (parsed && parsed < until) until = parsed;
  }

  if (!freq || interval < 1) {
    return [{ startsAt, endsAt, allDay, timezone }];
  }

  const results: OccurrenceSeed[] = [];
  let cursor = new Date(startsAt);
  let n = 0;
  while (cursor <= until && cursor <= horizonEnd) {
    results.push({
      startsAt: new Date(cursor),
      endsAt: new Date(cursor.getTime() + durationMs),
      allDay,
      timezone,
    });
    n += 1;
    if (count > 0 && n >= count) break;
    cursor = addByFreq(cursor, freq, interval);
  }
  return results;
}

function addByFreq(date: Date, freq: string, interval: number): Date {
  const d = new Date(date);
  if (freq === "DAILY") d.setUTCDate(d.getUTCDate() + interval);
  else if (freq === "WEEKLY") d.setUTCDate(d.getUTCDate() + 7 * interval);
  else if (freq === "MONTHLY") d.setUTCMonth(d.getUTCMonth() + interval);
  return d;
}

function parseIcsDate(value: string): Date | null {
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return new Date(Date.UTC(y, m, d));
  }
  if (/^\d{8}T\d{6}Z$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    const hh = Number(value.slice(9, 11));
    const mm = Number(value.slice(11, 13));
    const ss = Number(value.slice(13, 15));
    return new Date(Date.UTC(y, m, d, hh, mm, ss));
  }
  return null;
}

const WEEKDAYS: Record<string, string> = {
  MO: "lunes",
  TU: "martes",
  WE: "miércoles",
  TH: "jueves",
  FR: "viernes",
  SA: "sábados",
  SU: "domingos",
};

function joinDays(days: string[]) {
  if (days.length <= 1) return days[0] ?? "";
  if (days.length === 2) return `${days[0]} y ${days[1]}`;
  return `${days.slice(0, -1).join(", ")} y ${days.at(-1)}`;
}

export function recurrenceLabel(rrule: string | null | undefined, weekday?: string | null): string | null {
  if (!rrule) return null;
  const freq = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule)?.[1]?.toUpperCase();
  const interval = Math.max(1, Number(/INTERVAL=(\d+)/i.exec(rrule)?.[1] ?? 1));
  if (freq === "DAILY") return interval === 1 ? "Todos los días" : `Cada ${interval} días`;
  if (freq === "WEEKLY") {
    const byday = /BYDAY=([A-Z0-9,+-]+)/i.exec(rrule)?.[1]?.toUpperCase().split(",")
      .map((day) => WEEKDAYS[day.replace(/^[+-]?\d+/, "")]).filter((day): day is string => Boolean(day));
    const fromWeekday = weekday?.replace(/sábado$/i, "sábados").replace(/domingo$/i, "domingos");
    const days = byday && byday.length > 1 ? byday : fromWeekday ? [fromWeekday] : byday?.length ? byday : [];
    if (days.length) {
      const list = joinDays(days);
      return interval === 1 ? `Todos los ${list}` : `Cada ${interval} semanas, los ${list}`;
    }
    return interval === 1 ? "Cada semana" : `Cada ${interval} semanas`;
  }
  if (freq === "MONTHLY") return interval === 1 ? "Cada mes" : `Cada ${interval} meses`;
  return "Se repite";
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}
