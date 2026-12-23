import assert from "node:assert/strict";
import { test } from "node:test";
import { planMatchesSource, wallChronological, type SocialDate } from "../social";

function plan(partial: Partial<SocialDate>): SocialDate {
  return {
    occurrence_id: "occ",
    event_id: "evt",
    title: "Show",
    starts_at: "2026-12-26T23:00:00.000Z",
    ends_at: "2026-12-27T01:00:00.000Z",
    all_day: false,
    timezone: "America/Argentina/Buenos_Aires",
    cover_image_url: null,
    author_slug: "gabi",
    author_name: "Gabi",
    zone: null,
    tag_slugs: [],
    author_id: "gabi",
    distributable: true,
    activity_at: "2026-12-23T12:00:00.000Z",
    published_at: "2026-12-23T12:00:00.000Z",
    reposts: [],
    venue_name: "Konex",
    venue_id: "konex",
    city: null,
    following: true,
    suggested: false,
    own: false,
    saved: false,
    going: false,
    overlap: false,
    contributions: [],
    ...partial,
  };
}

test("el muro puede quedarse con una persona, un lugar o un grupo", () => {
  const published = plan({});
  const shared = plan({ occurrence_id: "shared", author_id: "otra", reposts: [{ id: "ana", name: "Ana", slug: "ana", note: "", shared_at: "2026-12-23T12:00:00.000Z" }] });
  const grouped = plan({ occurrence_id: "group", contributions: [{ group_id: "danza", added_by: "ana", name: "Ana" }] });
  assert.equal(planMatchesSource(published, { personId: "gabi" }), true);
  assert.equal(planMatchesSource(shared, { personId: "ana" }), true);
  assert.equal(planMatchesSource(published, { personId: "ana" }), false);
  assert.equal(planMatchesSource(published, { venueId: "konex" }), true);
  assert.equal(planMatchesSource(published, { venueId: "otro" }), false);
  assert.equal(planMatchesSource(grouped, { groupId: "danza" }), true);
  assert.equal(planMatchesSource(published, { groupId: "danza" }), false);
});

test("una agenda aislada se ordena por fecha aunque el muro esté en próximos", () => {
  assert.equal(wallChronological("todo", undefined, true), true);
  assert.equal(wallChronological("todo"), false);
});
