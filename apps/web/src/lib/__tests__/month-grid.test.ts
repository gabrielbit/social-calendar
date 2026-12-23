import assert from "node:assert/strict";
import { test } from "node:test";
import { monthGridDays, startOfMonthZoned, zonedDayKey } from "../dates";

test("la grilla de diciembre 2026 empieza el lunes 30 de noviembre", () => {
  const monthStart = startOfMonthZoned(new Date("2026-12-15T15:00:00.000Z"));
  const keys = monthGridDays(monthStart).map((day) => zonedDayKey(day));
  assert.equal(keys[0], "2026-11-30");
  assert.equal(keys[1], "2026-12-01");
  assert.equal(keys.includes("2026-12-23"), true);
  assert.equal(keys.at(-1), "2027-01-03");
});
