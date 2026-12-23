import assert from "node:assert/strict";
import { test } from "node:test";
import { collapseRecurringPlans, dateWindow, filterPlans } from "../social.ts";
import type { SocialDate } from "../types.ts";

const zone = "America/Argentina/Buenos_Aires";

function plan(partial: Partial<SocialDate>): SocialDate {
  return {
    occurrence_id: partial.occurrence_id ?? "a",
    event_id: partial.event_id ?? "e",
    title: "Plan",
    starts_at: "2026-12-21T22:00:00.000Z",
    ends_at: "2026-12-22T00:00:00.000Z",
    all_day: false,
    timezone: zone,
    cover_image_url: null,
    author_id: "author",
    author_slug: "ana",
    author_name: "Ana",
    zone: "Palermo",
    city: "Buenos Aires",
    venue_name: "Sala",
    distributable: true,
    activity_at: "2026-12-19T12:00:00.000Z",
    published_at: "2026-12-19T12:00:00.000Z",
    reposts: [],
    saved: false,
    going: false,
    overlap: false,
    contributions: [],
    following: false,
    suggested: true,
    own: false,
    ...partial,
  };
}

test("esta semana termina el lunes siguiente a las 00:00 locales", () => {
  const now = new Date("2026-12-19T15:00:00.000Z");
  const window = dateWindow(now, "semana", zone);
  assert.equal(window.end?.toISOString(), "2026-12-21T03:00:00.000Z");
});

test("el calendario ordena por hora y el muro por actividad", () => {
  const early = plan({ occurrence_id: "early", starts_at: "2026-12-20T15:00:00.000Z", ends_at: "2026-12-20T16:00:00.000Z", activity_at: "2026-12-18T12:00:00.000Z" });
  const later = plan({ occurrence_id: "later", starts_at: "2026-12-20T22:00:00.000Z", ends_at: "2026-12-20T23:00:00.000Z", activity_at: "2026-12-19T12:00:00.000Z" });
  const now = new Date("2026-12-19T15:00:00.000Z");
  const wall = filterPlans([early, later], { range: "todo", now, zone, location: "" });
  const week = filterPlans([later, early], { range: "semana", now, zone, location: "" });
  const calendar = filterPlans([early, later], { range: "todo", now, zone, location: "", layers: ["suggested"] });
  assert.deepEqual(wall.map((event) => event.occurrence_id), ["later", "early"]);
  assert.deepEqual(week.map((event) => event.occurrence_id), ["early", "later"]);
  assert.deepEqual(calendar.map((event) => event.occurrence_id), ["early", "later"]);
});

test("la zona solo recorta sugerencias", () => {
  const saved = plan({ occurrence_id: "saved", saved: true, suggested: false, zone: "Córdoba" });
  const suggestion = plan({ occurrence_id: "sug", zone: "Palermo" });
  const now = new Date("2026-12-19T15:00:00.000Z");
  const result = filterPlans([saved, suggestion], {
    range: "todo",
    now,
    zone,
    location: "córdoba",
    layers: ["mine", "suggested"],
  });
  assert.deepEqual(result.map((event) => event.occurrence_id), ["saved"]);
});

test("el muro colapsa una serie a la próxima fecha", () => {
  const first = plan({ occurrence_id: "1", event_id: "series", starts_at: "2026-12-20T22:00:00.000Z", activity_at: "2026-12-19T10:00:00.000Z" });
  const second = plan({ occurrence_id: "2", event_id: "series", starts_at: "2026-12-27T22:00:00.000Z", activity_at: "2026-12-19T18:00:00.000Z" });
  const collapsed = collapseRecurringPlans([second, first]);
  assert.equal(collapsed.length, 1);
  assert.equal(collapsed[0]?.occurrence_id, "1");
  assert.equal(collapsed[0]?.activity_at, "2026-12-19T18:00:00.000Z");
});
