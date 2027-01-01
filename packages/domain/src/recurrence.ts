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

export type RecurrenceFreq = "DAILY" | "WEEKLY" | "MONTHLY";

export type ParsedRrule = {
  freq: RecurrenceFreq | null;
  interval: number;
  count: number | null;
  until: string | null;
  byday: string | null;
};

export function parseRruleParts(rrule: string | null | undefined): ParsedRrule {
  if (!rrule) return { freq: null, interval: 1, count: null, until: null, byday: null };
  const freqRaw = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule)?.[1]?.toUpperCase();
  const freq = freqRaw === "DAILY" || freqRaw === "WEEKLY" || freqRaw === "MONTHLY" ? freqRaw : null;
  const interval = Math.max(1, Number(/INTERVAL=(\d+)/i.exec(rrule)?.[1] ?? 1));
  const countRaw = Number(/COUNT=(\d+)/i.exec(rrule)?.[1] ?? 0);
  const until = /UNTIL=(\d{8}(?:T\d{6}Z)?)/i.exec(rrule)?.[1] ?? null;
  const byday = /BYDAY=([A-Z0-9,+-]+)/i.exec(rrule)?.[1]?.toUpperCase() ?? null;
  return {
    freq,
    interval,
    count: countRaw > 0 ? countRaw : null,
    until,
    byday,
  };
}

export function toIcsUntil(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildRrule(parts: {
  freq: RecurrenceFreq;
  interval?: number;
  count?: number | null;
  until?: string | null;
  byday?: string | null;
}): string {
  const chunks = [`FREQ=${parts.freq}`];
  const interval = Math.max(1, parts.interval ?? 1);
  if (interval > 1) chunks.push(`INTERVAL=${interval}`);
  if (parts.freq === "WEEKLY" && parts.byday) chunks.push(`BYDAY=${parts.byday}`);
  if (parts.count && parts.count > 0) chunks.push(`COUNT=${parts.count}`);
  else if (parts.until) chunks.push(`UNTIL=${parts.until}`);
  return chunks.join(";");
}

export function endRecurrenceAt(rrule: string, until: Date): string {
  const parts = parseRruleParts(rrule);
  if (!parts.freq) return rrule;
  return buildRrule({
    freq: parts.freq,
    interval: parts.interval,
    byday: parts.byday,
    until: toIcsUntil(until),
  });
}

export function occurrenceSlot(row: {
  starts_at?: string | null;
  original_starts_at?: string | null;
  series_starts_at?: string | null;
}): string {
  return row.series_starts_at || row.original_starts_at || row.starts_at || "";
}

export function truncateRruleBefore(rrule: string, slotStart: Date): string {
  return endRecurrenceAt(rrule, new Date(slotStart.getTime() - 1000));
}

export function remainingSeriesRrule(rrule: string, remainingCount: number | null): string {
  const parts = parseRruleParts(rrule);
  if (!parts.freq) return rrule;
  if (parts.count && remainingCount && remainingCount > 0) {
    return buildRrule({
      freq: parts.freq,
      interval: parts.interval,
      byday: parts.byday,
      count: remainingCount,
    });
  }
  return buildRrule({
    freq: parts.freq,
    interval: parts.interval,
    byday: parts.byday,
    until: parts.until,
  });
}

export function seriesSlotsBefore(
  startsAt: Date,
  endsAt: Date,
  rrule: string,
  slot: Date,
  horizonEnd: Date,
): number {
  return expandRrule({ startsAt, endsAt, rrule, horizonEnd }).filter((seed) => seed.startsAt < slot).length;
}

export function untilDateValue(until: string | null | undefined, timezone = DEFAULT_TIMEZONE): string {
  if (!until) return "";
  const parsed = parseIcsDate(until);
  if (!parsed) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

/** Compara reglas aunque el UNTIL venga en otro formato, si cae el mismo día local. */
export function sameRecurrence(
  left: string | null | undefined,
  right: string | null | undefined,
  timezone = DEFAULT_TIMEZONE,
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  const a = parseRruleParts(left);
  const b = parseRruleParts(right);
  return (
    a.freq === b.freq &&
    a.interval === b.interval &&
    a.count === b.count &&
    (a.byday ?? null) === (b.byday ?? null) &&
    untilDateValue(a.until, timezone) === untilDateValue(b.until, timezone)
  );
}

/** Una fecha de cierre anterior a esta ocurrencia deja la serie sin esa fecha. */
export function recurrenceIncludesInstant(rrule: string | null | undefined, instant: Date): boolean {
  if (!rrule) return false;
  const until = parseRruleParts(rrule).until;
  if (!until) return true;
  const parsed = parseIcsDate(until);
  if (!parsed) return true;
  return instant.getTime() <= parsed.getTime();
}

function parseIcsDate(value: string): Date | null {
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return new Date(Date.UTC(y, m, d, 23, 59, 59));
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

export function recurrenceLabel(
  rrule: string | null | undefined,
  weekday?: string | null,
  timezone = DEFAULT_TIMEZONE,
): string | null {
  if (!rrule) return null;
  const freq = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule)?.[1]?.toUpperCase();
  const interval = Math.max(1, Number(/INTERVAL=(\d+)/i.exec(rrule)?.[1] ?? 1));
  let label = "Se repite";
  if (freq === "DAILY") label = interval === 1 ? "Todos los días" : `Cada ${interval} días`;
  else if (freq === "WEEKLY") {
    const byday = /BYDAY=([A-Z0-9,+-]+)/i.exec(rrule)?.[1]?.toUpperCase().split(",")
      .map((day) => WEEKDAYS[day.replace(/^[+-]?\d+/, "")]).filter((day): day is string => Boolean(day));
    const fromWeekday = weekday?.replace(/sábado$/i, "sábados").replace(/domingo$/i, "domingos");
    const days = byday && byday.length > 1 ? byday : fromWeekday ? [fromWeekday] : byday?.length ? byday : [];
    if (days.length) {
      const list = joinDays(days);
      label = interval === 1 ? `Todos los ${list}` : `Cada ${interval} semanas, los ${list}`;
    } else {
      label = interval === 1 ? "Cada semana" : `Cada ${interval} semanas`;
    }
  } else if (freq === "MONTHLY") {
    label = interval === 1 ? "Cada mes" : `Cada ${interval} meses`;
  }

  const parts = parseRruleParts(rrule);
  if (parts.count) return `${label} · ${parts.count} ${parts.count === 1 ? "fecha" : "fechas"}`;
  if (parts.until) {
    const parsed = parseIcsDate(parts.until);
    if (!parsed) return label;
    const untilLabel = new Intl.DateTimeFormat("es", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: timezone,
    }).format(parsed);
    return `${label} · hasta el ${untilLabel}`;
  }
  return label;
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
