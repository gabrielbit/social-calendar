import { DEFAULT_TIMEZONE } from "./config";

const WEEKDAYS: Record<string, string> = {
  MO: "lunes",
  TU: "martes",
  WE: "miércoles",
  TH: "jueves",
  FR: "viernes",
  SA: "sábados",
  SU: "domingos",
};

export type RepeatFreq = "DAILY" | "WEEKLY" | "MONTHLY";

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function isAutoProfileSlug(slug: string | null | undefined): boolean {
  return Boolean(slug && /^persona-[0-9a-f]{12}$/.test(slug));
}

export function buildRrule(opts: {
  freq: RepeatFreq;
  interval?: number;
  count?: number | null;
  until?: string | null;
}): string {
  const parts = [`FREQ=${opts.freq}`];
  if (opts.interval && opts.interval > 1) parts.push(`INTERVAL=${opts.interval}`);
  if (opts.count) parts.push(`COUNT=${opts.count}`);
  if (opts.until) parts.push(`UNTIL=${opts.until}`);
  return parts.join(";");
}

export function recurrenceLabel(
  rrule: string | null | undefined,
  weekday?: string | null,
  _timezone = DEFAULT_TIMEZONE,
): string | null {
  if (!rrule) return null;
  const freq = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule)?.[1]?.toUpperCase();
  const interval = Math.max(1, Number(/INTERVAL=(\d+)/i.exec(rrule)?.[1] ?? 1));
  let label = "Se repite";
  if (freq === "DAILY") label = interval === 1 ? "Todos los días" : `Cada ${interval} días`;
  else if (freq === "WEEKLY") {
    const byday = /BYDAY=([A-Z0-9,+-]+)/i
      .exec(rrule)?.[1]
      ?.toUpperCase()
      .split(",")
      .map((day) => WEEKDAYS[day.replace(/^[+-]?\d+/, "")])
      .filter((day): day is string => Boolean(day));
    const fromWeekday = weekday?.replace(/sábado$/i, "sábados").replace(/domingo$/i, "domingos");
    const days = byday && byday.length > 1 ? byday : fromWeekday ? [fromWeekday] : byday?.length ? byday : [];
    if (days.length) {
      const list = days.length === 1 ? days[0]! : `${days.slice(0, -1).join(", ")} y ${days.at(-1)}`;
      label = interval === 1 ? `Todos los ${list}` : `Cada ${interval} semanas, los ${list}`;
    } else {
      label = interval === 1 ? "Cada semana" : `Cada ${interval} semanas`;
    }
  } else if (freq === "MONTHLY") {
    label = interval === 1 ? "Cada mes" : `Cada ${interval} meses`;
  }
  const count = /COUNT=(\d+)/i.exec(rrule)?.[1];
  if (count) label += ` · ${count} fechas`;
  return label;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function plainText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function textToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export const PROFILE_TYPE_LABELS: Record<string, string> = {
  person: "Persona",
  band: "Banda",
  collective: "Colectivo",
  producer: "Productor/a",
  venue: "Espacio",
  organization: "Organización",
};
