import { describe, expect, it } from "vitest";
import { interpretSearchQuery, zonedParts } from "../services/search-dates.js";

const buenosAiresNoon = new Date("2026-12-24T15:00:00.000Z");

describe("fechas de búsqueda", () => {
  it("interpreta «el mes pasado» en la zona del usuario", () => {
    const window = interpretSearchQuery({
      query: "la clase a la que fui en Almagro el mes pasado",
      timezone: "America/Argentina/Buenos_Aires",
      now: buenosAiresNoon,
    });
    expect(window.when).toBe("past");
    expect(window.leftoverQuery.toLowerCase()).toContain("almagro");
    expect(window.leftoverQuery.toLowerCase()).toContain("clase");
    expect(window.leftoverQuery.toLowerCase()).not.toContain("fui");
    expect(window.leftoverQuery.toLowerCase()).not.toContain("mes pasado");
    expect(zonedParts(window.from, window.timezone)).toMatchObject({ year: 2026, month: 11, day: 1, hour: 0 });
    expect(zonedParts(window.to, window.timezone)).toMatchObject({ year: 2026, month: 11, day: 30 });
  });

  it("cambia el mes según la zona horaria cerca del límite", () => {
    const instant = new Date("2026-12-01T02:30:00.000Z");
    const buenosAires = interpretSearchQuery({
      query: "milonga el mes pasado",
      timezone: "America/Argentina/Buenos_Aires",
      now: instant,
    });
    const auckland = interpretSearchQuery({
      query: "milonga el mes pasado",
      timezone: "Pacific/Auckland",
      now: instant,
    });
    expect(zonedParts(buenosAires.from, buenosAires.timezone).month).toBe(10);
    expect(zonedParts(auckland.from, auckland.timezone).month).toBe(11);
  });

  it("deja ganar a los filtros explícitos sobre la expresión y el recuerdo", () => {
    const window = interpretSearchQuery({
      query: "la clase a la que fui el mes pasado",
      when: "upcoming",
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-01-31T23:59:59.000Z",
      timezone: "America/Argentina/Buenos_Aires",
      now: buenosAiresNoon,
    });
    expect(window.when).toBe("upcoming");
    expect(window.from.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(window.to.toISOString()).toBe("2027-01-31T23:59:59.000Z");
  });

  it("permite pasar a pasados sin perder el texto", () => {
    const window = interpretSearchQuery({
      query: "tango",
      when: "past",
      timezone: "America/Argentina/Buenos_Aires",
      now: buenosAiresNoon,
    });
    expect(window.when).toBe("past");
    expect(window.to.getTime()).toBe(buenosAiresNoon.getTime());
    expect(window.leftoverQuery).toBe("tango");
  });
});
