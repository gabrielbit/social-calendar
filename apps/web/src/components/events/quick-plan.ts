import { addDays, startOfDay } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
import { z } from "zod";

const KEY = "agenda:guest-plan:v1";
const draftSchema = z.object({
  title: z.string().trim().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  allDay: z.boolean(),
  locationMode: z.enum(["online", "physical", "hybrid"]),
  locationLabel: z.string().max(300),
  link: z.string().max(2048),
  expiresAt: z.number(),
});

type Draft = Omit<z.infer<typeof draftSchema>, "expiresAt">;

// Persist only fields typed before login, never identity, audience or consent.
export function saveGuestPlan(draft: Draft) {
  const value = draftSchema.parse({ ...draft, expiresAt: Date.now() + 86_400_000 });
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    throw new Error("Habilitá el almacenamiento de este navegador para conservar el borrador al entrar.");
  }
}

export function clearGuestPlan() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage may be unavailable even after a successful publication.
  }
}

export function readGuestPlan(): Draft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = draftSchema.safeParse(JSON.parse(raw));
    if (value.success && value.data.expiresAt > Date.now()) return value.data;
  } catch {
    // A malformed or blocked local draft must not prevent manual publication.
  }
  clearGuestPlan();
  return null;
}

// The picker exposes wall-clock components. Calendar day boundaries belong to
// the event's timezone, not the browser's timezone or a fixed 24-hour offset.
export function planTimes(start: Date, end: Date, allDay: boolean, timezone: string) {
  const first = allDay ? startOfDay(start) : start;
  const last = allDay ? addDays(first, 1) : end;
  return {
    startsAt: fromZonedTime(first, timezone).toISOString(),
    endsAt: fromZonedTime(last, timezone).toISOString(),
  };
}
