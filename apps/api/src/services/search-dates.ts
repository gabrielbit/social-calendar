import { DEFAULT_TIMEZONE } from "@agenda/domain";

export type SearchWhen = "upcoming" | "past";

export type SearchWindow = {
  from: Date;
  to: Date;
  when: SearchWhen;
  leftoverQuery: string;
  timezone: string;
};

const MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(raw?: string | null): string {
  const value = raw?.trim();
  if (value && isValidTimeZone(value)) return value;
  return DEFAULT_TIMEZONE;
}

export function foldSearchText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function partValue(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): number {
  return Number(parts.find((part) => part.type === type)?.value ?? "0");
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return {
    year: partValue(parts, "year"),
    month: partValue(parts, "month"),
    day: partValue(parts, "day"),
    hour: partValue(parts, "hour"),
    minute: partValue(parts, "minute"),
    second: partValue(parts, "second"),
  };
}

export function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date {
  const wanted = Date.UTC(year, month - 1, day, hour, minute, second);
  let utc = wanted;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const delta = wanted - asUtc;
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc);
}

function startOfZonedDay(parts: ZonedParts, timeZone: string): Date {
  return zonedLocalToUtc(parts.year, parts.month, parts.day, 0, 0, 0, timeZone);
}

function addZonedDays(parts: ZonedParts, days: number, timeZone: string): ZonedParts {
  const noon = zonedLocalToUtc(parts.year, parts.month, parts.day, 12, 0, 0, timeZone);
  return zonedParts(new Date(noon.getTime() + days * 86_400_000), timeZone);
}

function weekdayMonday0(date: Date, timeZone: string): number {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[weekday] ?? 0;
}

function monthRange(year: number, month: number, timeZone: string): { from: Date; to: Date } {
  const from = zonedLocalToUtc(year, month, 1, 0, 0, 0, timeZone);
  const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const to = new Date(zonedLocalToUtc(nextMonth.year, nextMonth.month, 1, 0, 0, 0, timeZone).getTime() - 1);
  return { from, to };
}

function dayRange(parts: ZonedParts, timeZone: string): { from: Date; to: Date } {
  const from = startOfZonedDay(parts, timeZone);
  const next = addZonedDays(parts, 1, timeZone);
  const to = new Date(startOfZonedDay(next, timeZone).getTime() - 1);
  return { from, to };
}

function weekRange(now: Date, timeZone: string, offsetWeeks: number): { from: Date; to: Date } {
  const parts = zonedParts(now, timeZone);
  const mondayThisWeek = addZonedDays(parts, -weekdayMonday0(now, timeZone), timeZone);
  const monday = addZonedDays(mondayThisWeek, offsetWeeks * 7, timeZone);
  const from = startOfZonedDay(monday, timeZone);
  const nextMonday = addZonedDays(monday, 7, timeZone);
  const to = new Date(startOfZonedDay(nextMonday, timeZone).getTime() - 1);
  return { from, to };
}

function weekendRange(now: Date, timeZone: string, offsetWeeks: number): { from: Date; to: Date } {
  const week = weekRange(now, timeZone, offsetWeeks);
  const monday = zonedParts(week.from, timeZone);
  const saturday = addZonedDays(monday, 5, timeZone);
  return { from: startOfZonedDay(saturday, timeZone), to: week.to };
}

function yearRange(year: number, timeZone: string): { from: Date; to: Date } {
  return {
    from: zonedLocalToUtc(year, 1, 1, 0, 0, 0, timeZone),
    to: new Date(zonedLocalToUtc(year + 1, 1, 1, 0, 0, 0, timeZone).getTime() - 1),
  };
}

function defaultWindow(now: Date, when: SearchWhen): { from: Date; to: Date } {
  if (when === "past") {
    return { from: new Date(now.getTime() - 730 * 86_400_000), to: now };
  }
  return { from: now, to: new Date(now.getTime() + 366 * 86_400_000) };
}

function stripPattern(source: string, pattern: RegExp): { text: string; matched: boolean } {
  const folded = foldSearchText(source);
  const match = pattern.exec(folded);
  if (!match || match.index === undefined) return { text: source, matched: false };
  const before = source.slice(0, match.index);
  const after = source.slice(match.index + match[0].length);
  return { text: `${before} ${after}`.replace(/\s+/g, " ").trim(), matched: true };
}

type DateHint = {
  pattern: RegExp;
  when: SearchWhen;
  range: (now: Date, timeZone: string) => { from: Date; to: Date };
};

function dateHints(): DateHint[] {
  return [
    {
      pattern: /\b(?:el\s+)?mes\s+pasado\b/,
      when: "past",
      range: (now, timeZone) => {
        const parts = zonedParts(now, timeZone);
        const month = parts.month === 1 ? 12 : parts.month - 1;
        const year = parts.month === 1 ? parts.year - 1 : parts.year;
        return monthRange(year, month, timeZone);
      },
    },
    {
      pattern: /\b(?:el\s+)?(?:mes\s+que\s+viene|proximo\s+mes)\b/,
      when: "upcoming",
      range: (now, timeZone) => {
        const parts = zonedParts(now, timeZone);
        const month = parts.month === 12 ? 1 : parts.month + 1;
        const year = parts.month === 12 ? parts.year + 1 : parts.year;
        return monthRange(year, month, timeZone);
      },
    },
    {
      pattern: /\beste\s+mes\b/,
      when: "upcoming",
      range: (now, timeZone) => {
        const parts = zonedParts(now, timeZone);
        return monthRange(parts.year, parts.month, timeZone);
      },
    },
    {
      pattern: /\b(?:la\s+)?semana\s+pasada\b/,
      when: "past",
      range: (now, timeZone) => weekRange(now, timeZone, -1),
    },
    {
      pattern: /\b(?:la\s+)?(?:semana\s+que\s+viene|proxima\s+semana)\b/,
      when: "upcoming",
      range: (now, timeZone) => weekRange(now, timeZone, 1),
    },
    {
      pattern: /\besta\s+semana\b/,
      when: "upcoming",
      range: (now, timeZone) => weekRange(now, timeZone, 0),
    },
    {
      pattern: /\b(?:el\s+)?(?:finde|fin\s+de\s+semana)\s+pasado\b/,
      when: "past",
      range: (now, timeZone) => weekendRange(now, timeZone, 1),
    },
    {
      pattern: /\b(?:el\s+)?(?:proximo\s+)?(?:finde|fin\s+de\s+semana)(?:\s+que\s+viene)?\b/,
      when: "upcoming",
      range: (now, timeZone) => weekendRange(now, timeZone, 0),
    },
    {
      pattern: /\b(?:el\s+)?ano\s+pasado\b/,
      when: "past",
      range: (now, timeZone) => yearRange(zonedParts(now, timeZone).year - 1, timeZone),
    },
    {
      pattern: /\beste\s+ano\b/,
      when: "upcoming",
      range: (now, timeZone) => yearRange(zonedParts(now, timeZone).year, timeZone),
    },
    {
      pattern: /\bayer\b/,
      when: "past",
      range: (now, timeZone) => dayRange(addZonedDays(zonedParts(now, timeZone), -1, timeZone), timeZone),
    },
    {
      pattern: /\bhoy\b/,
      when: "upcoming",
      range: (now, timeZone) => dayRange(zonedParts(now, timeZone), timeZone),
    },
    {
      pattern: /\bmanana\b/,
      when: "upcoming",
      range: (now, timeZone) => dayRange(addZonedDays(zonedParts(now, timeZone), 1, timeZone), timeZone),
    },
  ];
}

const PAST_MEMORY = /\b(?:a\s+la\s+que\s+fui|a\s+las\s+que\s+fui|al\s+que\s+fui|a\s+los\s+que\s+fui|que\s+fui|fui|fuimos|asisti)\b/;

export function interpretSearchQuery(input: {
  query?: string;
  when?: SearchWhen;
  from?: string;
  to?: string;
  timezone?: string;
  now?: Date;
}): SearchWindow {
  const now = input.now ?? new Date();
  const timezone = resolveTimeZone(input.timezone);
  let leftover = (input.query ?? "").trim();
  let inferredWhen: SearchWhen | undefined;
  let inferredRange: { from: Date; to: Date } | undefined;

  for (const hint of dateHints()) {
    const stripped = stripPattern(leftover, hint.pattern);
    if (stripped.matched) {
      leftover = stripped.text;
      inferredWhen = hint.when;
      inferredRange = hint.range(now, timezone);
      break;
    }
  }

  const monthMatch = foldSearchText(leftover).match(
    /\b(?:en\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+pasado)?\b/,
  );
  if (!inferredRange && monthMatch) {
    const stripped = stripPattern(
      leftover,
      /\b(?:en\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+pasado)?\b/,
    );
    leftover = stripped.text;
    const month = MONTHS[monthMatch[1] ?? ""] ?? 1;
    const parts = zonedParts(now, timezone);
    const pastMonth = Boolean(monthMatch[0]?.includes("pasado")) || month < parts.month;
    const year = pastMonth && month >= parts.month ? parts.year - 1 : parts.year;
    inferredRange = monthRange(year, month, timezone);
    inferredWhen = inferredRange.to < now ? "past" : "upcoming";
  }

  const memory = stripPattern(leftover, PAST_MEMORY);
  if (memory.matched) {
    leftover = memory.text.replace(/\b(?:la|el|los|las|a|en)\b/gi, " ").replace(/\s+/g, " ").trim();
    inferredWhen ??= "past";
  }

  leftover = leftover.replace(/\s+/g, " ").trim();

  const explicitFrom = input.from ? new Date(input.from) : undefined;
  const explicitTo = input.to ? new Date(input.to) : undefined;
  if (explicitFrom && Number.isNaN(explicitFrom.getTime())) {
    throw Object.assign(new Error("La fecha inicial no es válida"), { statusCode: 400 });
  }
  if (explicitTo && Number.isNaN(explicitTo.getTime())) {
    throw Object.assign(new Error("La fecha final no es válida"), { statusCode: 400 });
  }

  if (explicitFrom || explicitTo) {
    const when = input.when ?? (explicitTo && explicitTo <= now ? "past" : "upcoming");
    const fallback = defaultWindow(now, when);
    return {
      from: explicitFrom ?? fallback.from,
      to: explicitTo ?? fallback.to,
      when,
      leftoverQuery: leftover,
      timezone,
    };
  }

  if (input.when) {
    const window = defaultWindow(now, input.when);
    return { ...window, when: input.when, leftoverQuery: leftover, timezone };
  }

  if (inferredRange) {
    return {
      from: inferredRange.from,
      to: inferredRange.to,
      when: inferredWhen ?? (inferredRange.to < now ? "past" : "upcoming"),
      leftoverQuery: leftover,
      timezone,
    };
  }

  const when = inferredWhen ?? "upcoming";
  return { ...defaultWindow(now, when), when, leftoverQuery: leftover, timezone };
}
