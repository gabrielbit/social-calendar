import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSearchPath } from "../search-path.ts";

test("la búsqueda nativa manda timezone y omite when si no se eligió", () => {
  const path = buildSearchPath({ q: "  Almagro  ", timezone: "America/Argentina/Buenos_Aires" });
  assert.equal(path.includes("q=Almagro"), true);
  assert.equal(path.includes("when="), false);
  assert.equal(path.includes("timezone=America%2FArgentina%2FBuenos_Aires"), true);
});

test("un filtro explícito de pasados viaja en when", () => {
  const path = buildSearchPath({ q: "tango", when: "past", timezone: "UTC" });
  assert.equal(path.includes("when=past"), true);
});
