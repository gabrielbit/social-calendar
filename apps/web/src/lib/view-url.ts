import { ranges, type PlanRange } from "./social";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const WALL_KEYS = ["rango", "fecha", "zone", "persona", "lugar"] as const;
const CALENDAR_KEYS = ["rango", "fecha", "zone", "vista", "persona"] as const;

export function parseRange(value: string | null | undefined): PlanRange {
  return value && Object.hasOwn(ranges, value) ? (value as PlanRange) : "todo";
}

export function parseDay(value: string | null | undefined): string | undefined {
  if (!value || !DAY.test(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return value;
}

export function parseZone(value: string | null | undefined): string | undefined {
  const zone = value?.trim().slice(0, 120) ?? "";
  return zone || undefined;
}

export function parseVista(value: string | null | undefined): "lista" | "semana" | "mes" | undefined {
  if (value === "lista" || value === "semana" || value === "mes") return value;
  return undefined;
}

export function hasSharedFilter(params: URLSearchParams): boolean {
  return Boolean(params.get("rango") || parseDay(params.get("fecha")) || params.has("zone") || params.get("persona") || params.get("lugar") || params.get("muro") === "1");
}

export function shareableSearch(params: URLSearchParams, calendar = false): string {
  const out = new URLSearchParams();
  for (const key of calendar ? CALENDAR_KEYS : WALL_KEYS) {
    const value = params.get(key);
    if (!value) continue;
    if (key === "rango") {
      if (!Object.hasOwn(ranges, value) || value === "todo") continue;
      out.set(key, value);
      continue;
    }
    if (key === "fecha") {
      const day = parseDay(value);
      if (day) out.set(key, day);
      continue;
    }
    if (key === "zone") {
      const zone = parseZone(value);
      if (zone) out.set(key, zone);
      continue;
    }
    if (key === "vista") {
      const vista = parseVista(value);
      if (vista) out.set(key, vista);
      continue;
    }
    if ((key === "persona" || key === "lugar") && SLUG.test(value) && value.length <= 80) out.set(key, value);
  }
  return out.toString();
}

export function shareablePath(pathname: string, params: URLSearchParams): string {
  const calendar = pathname.startsWith("/mi-agenda");
  const search = shareableSearch(params, calendar);
  const path = calendar ? "/mi-agenda" : "/";
  return search ? `${path}?${search}` : path;
}
