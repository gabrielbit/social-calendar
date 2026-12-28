import assert from "node:assert/strict";
import { test } from "node:test";
import { collapseRecurringPlans, filterPlans, wallPreview, WALL_PREVIEW, type SocialDate } from "../social";

const zone = "America/Argentina/Buenos_Aires";
const now = new Date("2026-12-23T15:00:00.000Z");

function plans(count: number): SocialDate[] {
  return Array.from({ length: count }, (_, index) => ({
    occurrence_id: `occ-${String(index).padStart(3, "0")}`,
    event_id: `evt-${index}`,
    author_id: `autor-${index % 3}`,
    starts_at: new Date(+now + ((index * 7) % count + 1) * 3_600_000).toISOString(),
    ends_at: new Date(+now + ((index * 7) % count + 2) * 3_600_000).toISOString(),
    activity_at: new Date(+now - index * 60_000).toISOString(),
    published_at: new Date(+now - index * 60_000).toISOString(),
    reposts: [],
    contributions: [],
    suggested: true,
  }) as unknown as SocialDate);
}

test("el adelanto son los primeros planes de la lista completa, en el mismo orden", () => {
  const events = plans(100);
  const all = collapseRecurringPlans(filterPlans(events, { range: "todo", now, zone, location: "" }));
  const preview = wallPreview(events, now, zone);
  assert.equal(preview?.total, 100);
  assert.deepEqual(
    preview?.events.map((event) => event.occurrence_id),
    all.slice(0, WALL_PREVIEW).map((event) => event.occurrence_id),
  );
});

test("una lista corta va entera", () => {
  assert.equal(wallPreview(plans(WALL_PREVIEW), now, zone), null);
});

test("muchas fechas de un mismo plan cuentan como uno solo", () => {
  const repeated = plans(100).map((event) => ({ ...event, event_id: "clase" }));
  assert.equal(wallPreview(repeated, now, zone), null);
});
