import assert from "node:assert/strict";
import { test } from "node:test";
import { inLayer, type SocialDate } from "../social";

function plan(partial: Partial<SocialDate>): SocialDate {
  return {
    occurrence_id: "occ-1",
    event_id: "evt-1",
    title: "Show",
    starts_at: "2026-12-22T23:00:00.000Z",
    ends_at: "2026-12-23T01:00:00.000Z",
    all_day: false,
    timezone: "America/Argentina/Buenos_Aires",
    cover_image_url: null,
    author_slug: "autora",
    author_name: "Autora",
    zone: "San Telmo",
    tag_slugs: [],
    author_id: "author-1",
    distributable: true,
    activity_at: "2026-12-20T12:00:00.000Z",
    published_at: "2026-12-20T12:00:00.000Z",
    reposts: [],
    venue_name: "Bebop Club",
    venue_id: "venue-1",
    venue_slug: "bebop-club",
    city: "CABA",
    following: false,
    venueFollowing: false,
    suggested: true,
    own: false,
    saved: false,
    going: false,
    overlap: false,
    contributions: [],
    ...partial,
  };
}

test("un evento de un lugar seguido cuenta como siguiendo y como capa de lugares", () => {
  const event = plan({ following: true, venueFollowing: true, suggested: false });
  assert.equal(inLayer(event, ["following"]), true);
  assert.equal(inLayer(event, ["venues"]), true);
  assert.equal(inLayer(event, ["suggested"]), false);
});

test("un evento sugerido sin lugar seguido no entra por la capa de lugares", () => {
  const event = plan({});
  assert.equal(inLayer(event, ["venues"]), false);
  assert.equal(inLayer(event, ["following"]), false);
  assert.equal(inLayer(event, ["suggested"]), true);
});
