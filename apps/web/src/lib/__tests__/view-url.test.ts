import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasSharedFilter,
  parseDay,
  parseRange,
  parseVista,
  parseZone,
  shareablePath,
} from "../view-url";

test("rango, fecha y zona se validan antes de aplicarlos", () => {
  assert.equal(parseRange("hoy"), "hoy");
  assert.equal(parseRange("ayer"), "todo");
  assert.equal(parseRange(""), "todo");
  assert.equal(parseDay("2026-12-23"), "2026-12-23");
  assert.equal(parseDay("2026-02-31"), undefined);
  assert.equal(parseDay("23-12-2026"), undefined);
  assert.equal(parseZone("  San Telmo  "), "San Telmo");
  assert.equal(parseZone("   "), undefined);
  assert.equal(parseVista("mes"), "mes");
  assert.equal(parseVista("agenda"), undefined);
});

test("un enlace filtrado se reconoce aunque use el parámetro antiguo", () => {
  assert.equal(hasSharedFilter(new URLSearchParams("rango=hoy")), true);
  assert.equal(hasSharedFilter(new URLSearchParams("fecha=2026-12-23")), true);
  assert.equal(hasSharedFilter(new URLSearchParams("muro=1")), true);
  assert.equal(hasSharedFilter(new URLSearchParams("")), false);
});

test("compartir una vista solo copia filtros públicos", () => {
  const wall = new URLSearchParams("rango=hoy&fecha=2026-12-23&zone=Palermo&persona=ana-yoga&lugar=bebop-club&capas=mine&grupo=secreto&done=save&muro=1");
  assert.equal(shareablePath("/", wall), "/?rango=hoy&fecha=2026-12-23&zone=Palermo&persona=ana-yoga&lugar=bebop-club");
  const calendar = new URLSearchParams("vista=mes&persona=ana&solo=mine&desde=muro&rango=semana");
  assert.equal(shareablePath("/mi-agenda", calendar), "/mi-agenda?rango=semana&vista=mes&persona=ana");
  assert.equal(shareablePath("/", new URLSearchParams("rango=todo")), "/");
});
