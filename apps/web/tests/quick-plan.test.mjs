import assert from "node:assert/strict";
import test from "node:test";
import { clearGuestPlan, planTimes, readGuestPlan, saveGuestPlan } from "../src/components/events/quick-plan.ts";

test("día completo en Buenos Aires y horario con cambio de día UTC", () => {
  const zone = "America/Argentina/Buenos_Aires";
  const start = new Date(2030, 2, 1, 22);
  const end = new Date(2030, 2, 1, 23);
  assert.deepEqual(planTimes(start, end, true, zone), {
    startsAt: "2030-03-01T03:00:00.000Z", endsAt: "2030-03-02T03:00:00.000Z",
  });
  assert.deepEqual(planTimes(start, end, false, zone), {
    startsAt: "2030-03-02T01:00:00.000Z", endsAt: "2030-03-02T02:00:00.000Z",
  });
});

test("el borrador expira, no recupera una confirmación y se elimina al publicar", () => {
  let raw = null;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => raw,
    setItem: (_, value) => { raw = value; },
    removeItem: () => { raw = null; },
  } });
  const draft = {
    title: "Clase de danza", allDay: false, locationMode: "online", locationLabel: "",
    startsAt: "2030-03-01T21:00:00.000Z", endsAt: "2030-03-01T22:00:00.000Z", link: "https://example.org",
  };
  saveGuestPlan({ ...draft, confirmed: true, publisher: { name: "Ana" } });
  const restored = readGuestPlan();
  assert.equal(restored.title, draft.title);
  assert.equal(restored.link, draft.link);
  assert.equal(restored.publisher, undefined);
  assert.equal(restored.confirmed, undefined);
  raw = JSON.stringify({ ...draft, expiresAt: Date.now() - 1 });
  assert.equal(readGuestPlan(), null);
  assert.equal(raw, null);
  raw = "{";
  assert.equal(readGuestPlan(), null);
  saveGuestPlan(draft);
  clearGuestPlan();
  assert.equal(readGuestPlan(), null);
});
