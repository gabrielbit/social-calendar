import assert from "node:assert/strict";
import { test } from "node:test";
import { collapseRecurringPlans, filterPlans, mixPublicationBursts, type SocialDate } from "../social";

const zone = "America/Argentina/Buenos_Aires";
const now = new Date("2026-12-23T15:00:00.000Z");

function plan(partial: Partial<SocialDate>): SocialDate {
  return {
    occurrence_id: "occ",
    event_id: partial.event_id ?? partial.occurrence_id ?? "evt",
    title: "Show",
    starts_at: "2026-12-26T23:00:00.000Z",
    ends_at: "2026-12-27T01:00:00.000Z",
    all_day: false,
    timezone: zone,
    cover_image_url: null,
    author_slug: "gabi",
    author_name: "Gabi",
    zone: "Palermo",
    tag_slugs: [],
    author_id: "gabi",
    distributable: true,
    activity_at: "2026-12-23T12:00:00.000Z",
    published_at: "2026-12-23T12:00:00.000Z",
    reposts: [],
    venue_name: "Konex",
    city: "CABA",
    following: false,
    suggested: true,
    own: false,
    saved: false,
    going: false,
    overlap: false,
    contributions: [],
    ...partial,
  };
}

test("esta semana, el finde y hoy ordenan el muro por fecha", () => {
  const sunday = plan({
    occurrence_id: "dom",
    starts_at: "2026-12-27T22:00:00.000Z",
    ends_at: "2026-12-28T00:00:00.000Z",
    activity_at: "2026-12-23T14:00:00.000Z",
  });
  const saturday = plan({
    occurrence_id: "sab",
    starts_at: "2026-12-26T23:00:00.000Z",
    ends_at: "2026-12-27T01:00:00.000Z",
    activity_at: "2026-12-23T13:00:00.000Z",
  });
  const week = filterPlans([sunday, saturday], { range: "semana", now, zone, location: "" });
  assert.deepEqual(week.map((event) => event.occurrence_id), ["sab", "dom"]);
  const weekend = filterPlans([sunday, saturday], { range: "finde", now, zone, location: "" });
  assert.deepEqual(weekend.map((event) => event.occurrence_id), ["sab", "dom"]);
});

test("próximos conserva el orden de publicación si no hay un lote", () => {
  const older = plan({
    occurrence_id: "older",
    starts_at: "2026-12-24T22:00:00.000Z",
    activity_at: "2026-12-20T12:00:00.000Z",
    published_at: "2026-12-20T12:00:00.000Z",
  });
  const newer = plan({
    occurrence_id: "newer",
    starts_at: "2026-12-28T22:00:00.000Z",
    activity_at: "2026-12-22T12:00:00.000Z",
    published_at: "2026-12-22T12:00:00.000Z",
  });
  const wall = collapseRecurringPlans(filterPlans([older, newer], { range: "todo", now, zone, location: "" }));
  assert.deepEqual(wall.map((event) => event.occurrence_id), ["newer", "older"]);
});

test("un lote de la misma fuente en próximos se ordena por fecha", () => {
  const batch = [
    plan({ occurrence_id: "feb13", starts_at: "2027-02-13T23:00:00.000Z", activity_at: "2026-12-23T12:04:00.000Z" }),
    plan({ occurrence_id: "feb12", starts_at: "2027-02-12T23:00:00.000Z", activity_at: "2026-12-23T12:03:00.000Z" }),
    plan({ occurrence_id: "ene30", starts_at: "2027-01-30T22:00:00.000Z", activity_at: "2026-12-23T12:02:00.000Z" }),
    plan({ occurrence_id: "ene29", starts_at: "2027-01-29T22:00:00.000Z", activity_at: "2026-12-23T12:01:00.000Z" }),
  ];
  assert.deepEqual(
    mixPublicationBursts(batch).map((event) => event.occurrence_id),
    ["ene29", "ene30", "feb12", "feb13"],
  );
});

test("un lote se intercala con otra fuente publicada en el mismo rato", () => {
  const batch = [
    plan({ occurrence_id: "g3", author_id: "gabi", starts_at: "2027-02-13T23:00:00.000Z", activity_at: "2026-12-23T12:05:00.000Z" }),
    plan({ occurrence_id: "g2", author_id: "gabi", starts_at: "2027-02-12T23:00:00.000Z", activity_at: "2026-12-23T12:04:00.000Z" }),
    plan({ occurrence_id: "ana", author_id: "ana", author_slug: "ana", starts_at: "2026-12-24T22:00:00.000Z", activity_at: "2026-12-23T12:03:00.000Z" }),
    plan({ occurrence_id: "g1", author_id: "gabi", starts_at: "2027-01-29T22:00:00.000Z", activity_at: "2026-12-23T12:02:00.000Z" }),
  ];
  assert.deepEqual(
    mixPublicationBursts(batch).map((event) => event.occurrence_id),
    ["g1", "ana", "g2", "g3"],
  );
});
