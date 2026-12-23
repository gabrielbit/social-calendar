import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agendaAttribution,
  parseAgendaDay,
  parseAgendaVista,
  parsePersonSlug,
  personAgendaHref,
  planBelongsToPerson,
} from "../person-agenda";

test("la agenda de una persona usa lista por defecto y conserva la fecha", () => {
  assert.equal(parseAgendaVista(undefined), "lista");
  assert.equal(parseAgendaVista("calendario"), "lista");
  assert.equal(parseAgendaVista("semana"), "semana");
  assert.equal(personAgendaHref("ana-yoga"), "/a/ana-yoga");
  assert.equal(
    personAgendaHref("ana-yoga", { vista: "semana", fecha: "2026-12-26" }),
    "/a/ana-yoga?vista=semana&fecha=2026-12-26",
  );
  assert.equal(personAgendaHref("ana-yoga", { vista: "lista", fecha: "26-12" }), "/a/ana-yoga");
});

test("un plan pertenece a quien lo publicó o lo recomendó", () => {
  const event = {
    author_id: "lucia",
    reposts: [{ id: "ana" }],
  };
  assert.equal(planBelongsToPerson(event, "lucia"), true);
  assert.equal(planBelongsToPerson(event, "ana"), true);
  assert.equal(planBelongsToPerson(event, "nico"), false);
});

test("la atribución prioriza a quien ya seguís", () => {
  const event = {
    author_id: "lucia",
    author_name: "Lucía",
    author_slug: "lucia",
    reposts: [
      { id: "nico", name: "Nico", slug: "nico" },
      { id: "ana", name: "Ana", slug: "ana" },
    ],
  };
  assert.deepEqual(agendaAttribution(event, ["ana"]), {
    id: "ana",
    name: "Ana",
    slug: "ana",
  });
  assert.equal(agendaAttribution({ ...event, reposts: [] })?.slug, "lucia");
  assert.equal(parseAgendaDay("2026-12-26"), "2026-12-26");
  assert.equal(parsePersonSlug("ana-yoga"), "ana-yoga");
  assert.equal(parsePersonSlug("../ana"), undefined);
});
