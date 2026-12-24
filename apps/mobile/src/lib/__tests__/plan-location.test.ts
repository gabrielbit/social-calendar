import assert from "node:assert/strict";
import { test } from "node:test";
import { locationPatch } from "../plan-location.ts";

test("editar sin tocar el lugar conserva el perfil asociado", () => {
  assert.deepEqual(locationPatch({ place: "Bebop Club ", online: false }, { place: "Bebop Club", online: false }), {});
  assert.deepEqual(locationPatch({ place: "", online: true }, { place: "Online", online: true }), {});
});

test("manda el lugar en un alta o cuando cambió", () => {
  assert.deepEqual(locationPatch({ place: " Konex ", online: false }), { locationLabel: "Konex" });
  assert.deepEqual(locationPatch({ place: "Konex", online: false }, { place: "Bebop Club" }), { locationLabel: "Konex" });
  assert.deepEqual(locationPatch({ place: "Bebop Club", online: true }, { place: "Bebop Club" }), { locationLabel: null });
});
