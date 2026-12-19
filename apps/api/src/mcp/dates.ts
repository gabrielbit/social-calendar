import { DEFAULT_TIMEZONE } from "@agenda/domain";

const OFFSET_RE = /(?:[zZ]|[+-]\d{2}:\d{2})$/;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function offsetFor(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
    hour: "2-digit",
  }).formatToParts(date);
  const raw = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT-3";
  const match = raw.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/i);
  if (!match) return "-03:00";
  return `${match[1]}${pad(Number(match[2]))}:${match[3] ?? "00"}`;
}

export function toOffsetDateTime(value: string, timeZone = DEFAULT_TIMEZONE, endOfDay = false): string {
  const trimmed = value.trim();
  if (OFFSET_RE.test(trimmed) && !Number.isNaN(Date.parse(trimmed))) {
    return new Date(trimmed).toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const local = `${trimmed}T${endOfDay ? "23:59:59" : "00:00:00"}`;
    const guess = new Date(`${local}${offsetFor(new Date(`${trimmed}T12:00:00Z`), timeZone)}`);
    return `${local}${offsetFor(guess, timeZone)}`;
  }
  const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(normalized)) {
    const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
    const guess = new Date(`${withSeconds}Z`);
    return `${withSeconds}${offsetFor(guess, timeZone)}`;
  }
  throw new Error(`Fecha inválida: ${value}. Usá ISO 8601, por ejemplo 2026-12-20T21:00:00-03:00`);
}

export function defaultEndsAt(startsAt: string, allDay: boolean) {
  const start = new Date(startsAt);
  if (allDay) {
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1000);
    return end.toISOString();
  }
  return new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString();
}

export function asDescriptionHtml(value: string | undefined) {
  if (!value?.trim()) return undefined;
  if (/<[a-z][\s\S]*>/i.test(value)) return value;
  return `<p>${value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>")}</p>`;
}
