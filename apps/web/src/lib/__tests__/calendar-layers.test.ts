import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultLayers,
  inLayer,
  planMatchesLocation,
  resolveSocialLayers,
  type SocialDate,
} from "../social";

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

const allowed = ["mine", "following", "venues", "suggested"];

test("semana y mes usan las mismas capas iniciales que la lista", () => {
  assert.deepEqual(
    resolveSocialLayers({ preferred: null, allowed }),
    defaultLayers,
  );
  assert.equal(defaultLayers.includes("suggested"), true);
});

test("un plan sugerido entra en las capas iniciales y sale si se apaga Sugeridos", () => {
  const event = plan({});
  assert.equal(inLayer(event, defaultLayers), true);
  assert.equal(inLayer(event, ["mine", "following", "going"]), false);
});

test("la URL capas manda sobre las preferencias guardadas", () => {
  assert.deepEqual(
    resolveSocialLayers({
      capas: "mine,suggested",
      preferred: ["mine", "following"],
      allowed,
    }),
    ["mine", "suggested"],
  );
});

test("la zona recorta sugerencias y deja pasar compromisos", () => {
  const suggested = plan({ zone: "Palermo", city: "CABA", venue_name: "FUEL" });
  const saved = plan({ suggested: false, saved: true, zone: "Palermo" });
  assert.equal(planMatchesLocation(suggested, "San Telmo", defaultLayers), false);
  assert.equal(planMatchesLocation(saved, "San Telmo", defaultLayers), true);
});
