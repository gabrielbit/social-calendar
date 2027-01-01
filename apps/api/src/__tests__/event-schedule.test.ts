import { describe, expect, it, vi } from "vitest";
import { planSchedule } from "../services/event-schedule.js";
import { listAgendaOccurrences, PublisherSchema } from "../services/events.js";
import { createServiceClient, createUserClient } from "../lib/supabase.js";

vi.mock("../lib/supabase.js", () => ({
  createServiceClient: vi.fn(),
  createUserClient: vi.fn(() => ({ rpc: vi.fn(async () => ({ data: [], error: null })) })),
}));

const single = {
  starts_at: "2030-03-01T21:00:00.000Z",
  ends_at: "2030-03-01T22:00:00.000Z",
  all_day: false,
  timezone: "America/Argentina/Buenos_Aires",
  rrule: null,
};
const weekly = { ...single, rrule: "FREQ=WEEKLY;COUNT=4" };
const shifted = { starts_at: "2030-03-08T23:00:00.000Z", ends_at: "2030-03-09T00:00:00.000Z" };
const now = new Date("2030-02-15T00:00:00Z");

describe("identidad de fechas", () => {
  it("reprograma una fecha suelta incluso en otra semana", () => {
    expect(planSchedule({ ...single, ...shifted }, single, now)).toEqual([
      { ...single, ...shifted, rrule: undefined, previous_starts_at: single.starts_at },
    ]);
  });

  it("preserva el día antes de asignar posiciones y no recicla ID al extender una serie", () => {
    const rows = planSchedule({ ...weekly, ...shifted }, weekly, now);
    expect(rows.map(row => row.previous_starts_at)).toEqual([
      "2030-03-08T21:00:00.000Z",
      "2030-03-15T21:00:00.000Z",
      "2030-03-22T21:00:00.000Z",
      null,
    ]);
  });

  it("al cambiar la frecuencia conserva los días compartidos y no mueve referencias a fechas nuevas", () => {
    const rows = planSchedule({ ...weekly, rrule: "FREQ=DAILY;COUNT=9" }, weekly, now);
    expect(rows.map(r => r.previous_starts_at).filter(Boolean)).toEqual([
      single.starts_at, "2030-03-08T21:00:00.000Z",
    ]);
  });

  it("no trunca al año de inicio las series que siguen vigentes", () => {
    const ongoing = { ...weekly, rrule: "FREQ=WEEKLY" };
    const rows = planSchedule(ongoing, ongoing, new Date("2033-01-10T00:00:00Z"));
    expect(rows.at(-1)?.starts_at.startsWith("2034-")).toBe(true);
  });

  it("rechaza fechas inválidas y reglas sin ocurrencias", () => {
    expect(() => planSchedule({ ...single, ends_at: now.toISOString() })).toThrow(/fin/);
    expect(() => planSchedule({ ...weekly, rrule: "FREQ=WEEKLY;UNTIL=20270101" })).toThrow(/fecha/);
  });

  it("al adelantar el cierre de una serie ya empezada cancela lo que sigue", () => {
    const previous = {
      starts_at: "2026-12-15T13:30:00.000Z",
      ends_at: "2026-12-15T15:30:00.000Z",
      all_day: false,
      timezone: "America/Argentina/Buenos_Aires",
      rrule: "FREQ=WEEKLY;UNTIL=20271223T025959Z",
    };
    const rows = planSchedule(
      { ...previous, rrule: "FREQ=WEEKLY;UNTIL=20261223T025959Z" },
      previous,
      new Date("2027-01-01T20:00:00.000Z"),
    );
    expect(rows).toEqual([]);
  });

  it("al cortar una serie deja las fechas previas y saca las siguientes", () => {
    const ongoing = { ...weekly, rrule: "FREQ=WEEKLY" };
    const rows = planSchedule(
      { ...ongoing, rrule: "FREQ=WEEKLY;UNTIL=20300308T210000Z" },
      ongoing,
      new Date("2030-03-02T00:00:00Z"),
    );
    expect(rows.map((row) => row.starts_at)).toEqual(["2030-03-08T21:00:00.000Z"]);
  });
});

describe("audiencia", () => {
  it("la agenda usa la sesión del lector, nunca service_role ni un UUID enviado por el cliente", async () => {
    await listAgendaOccurrences({ agendaId: "a", from: "start", to: "end", jwt: "session" });
    expect(createServiceClient).not.toHaveBeenCalled();
    expect(createUserClient).toHaveBeenCalledWith("session");
    const db = vi.mocked(createUserClient).mock.results[0]?.value;
    expect(db.rpc).toHaveBeenCalledWith("agenda_occurrences", { p_agenda_id: "a", p_from: "start", p_to: "end" });
  });

  it("requiere identidad, privacidad y consentimiento explícitos", () => {
    const publisher = { id: "a0000000-0000-4000-8000-000000000001", slug: "ana", name: "Ana", isPrivate: true };
    expect(PublisherSchema.safeParse(publisher).success).toBe(false);
    expect(PublisherSchema.safeParse({ ...publisher, confirmed: true }).success).toBe(true);
    expect(PublisherSchema.safeParse({ ...publisher, confirmed: true, isPrivate: undefined }).success).toBe(false);
  });
});
