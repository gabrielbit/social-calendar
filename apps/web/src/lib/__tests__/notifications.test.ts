import assert from "node:assert/strict";
import { test } from "node:test";
import { changeFingerprint, unreadChangeCount } from "../notifications";
import type { PlanChange } from "../social";

const change = (id: string, start: string): PlanChange => ({
  occurrence_id: id,
  title: "test",
  going: false,
  previous: { start, end: start, zone: "America/Argentina/Buenos_Aires", day: false, mode: "place", place: "fuel", link: null, cancelled: false },
  current_details: { start, end: start, zone: "America/Argentina/Buenos_Aires", day: false, mode: "place", place: "fuel", link: null, cancelled: false },
});

test("el contador cuenta solo los cambios que todavía no se abrieron", () => {
  const first = change("a", "2026-12-25T20:00:00Z");
  const second = change("b", "2026-12-26T20:00:00Z");
  assert.equal(unreadChangeCount([first, second], []), 2);
  assert.equal(unreadChangeCount([first, second], [changeFingerprint(first), changeFingerprint(second)]), 0);
});

test("un cambio nuevo vuelve a prender el contador", () => {
  const first = change("a", "2026-12-25T20:00:00Z");
  const updated = change("a", "2026-12-25T16:00:00Z");
  assert.equal(unreadChangeCount([updated], [changeFingerprint(first)]), 1);
});
