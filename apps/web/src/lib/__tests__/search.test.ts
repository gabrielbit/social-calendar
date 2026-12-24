import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSearchPath,
  hitToExploreResult,
  parseSearchWhen,
  resolveSearchTimeZone,
} from "../search";

test("arma la consulta de búsqueda sin enviar filtros vacíos", () => {
  assert.equal(buildSearchPath({}), "/search");
  assert.equal(
    buildSearchPath({
      q: "  clase en Almagro  ",
      when: "past",
      timezone: "America/Argentina/Buenos_Aires",
      zone: "Almagro",
      tag: "tango",
    }),
    "/search?q=clase+en+Almagro&when=past&timezone=America%2FArgentina%2FBuenos_Aires&zone=Almagro&tag=tango",
  );
});

test("omite when si el usuario no eligió próximos o pasados", () => {
  const path = buildSearchPath({ q: "el mes pasado", timezone: "UTC" });
  assert.equal(path.includes("when="), false);
  assert.equal(parseSearchWhen("past"), "past");
  assert.equal(parseSearchWhen("ayer"), undefined);
});

test("cae a la zona por defecto si el timezone no es válido", () => {
  assert.equal(resolveSearchTimeZone("America/Argentina/Buenos_Aires"), "America/Argentina/Buenos_Aires");
  assert.equal(resolveSearchTimeZone("no-es-zona"), "America/Argentina/Buenos_Aires");
});

test("mapea un hit de la API al resultado de Explorar", () => {
  const result = hitToExploreResult({
    occurrenceId: "occ-1",
    eventId: "evt-1",
    title: "Clase de tango",
    startsAt: "2026-11-12T22:00:00.000Z",
    endsAt: "2026-11-13T00:00:00.000Z",
    allDay: false,
    timezone: "America/Argentina/Buenos_Aires",
    coverImageUrl: null,
    authorSlug: "casa-almagro",
    authorName: "Casa Almagro",
    zone: "Almagro",
    tagSlugs: ["tango"],
    venueName: "Club Almagro",
    venueSlug: "club-almagro",
    relevance: 0.03,
    memoryKind: "going",
    memoryLabel: "Marcaste Voy",
  });
  assert.equal(result.occurrence_id, "occ-1");
  assert.equal(result.venue_name, "Club Almagro");
  assert.equal(result.memory_label, "Marcaste Voy");
});
