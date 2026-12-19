import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarProvider, Reconnect, type Provider, type Task } from "../jobs/calendar-provider.js";

const copy = "018b47f0-3e6f-4212-b260-c138a4e68d21";
const content = {
  occurrenceId: "f82eb512-b800-4c8e-adee-ab9e14016eef",
  title: "Clase de danza", location: "Salón A",
  startsAt: "2030-01-01T21:00:00Z", endsAt: "2030-01-01T22:00:00Z",
  timezone: "America/Argentina/Buenos_Aires", allDay: false,
};
const initial: Task = { sync_id: copy, version: "1", external_event_id: null, content };
const origin = "https://agenda.example.com";

function fake(provider: Provider) {
  const google = provider === "google";
  let stored: Record<string, unknown> | null = null;
  const remoteId = google ? copy.replaceAll("-", "") : "outlook-id";
  const writes: string[] = [];
  const http = vi.fn(async (input: string, options: RequestInit) => {
    const url = new URL(input);
    const method = options.method!;
    expect(url.pathname).not.toContain("primary");
    expect(url.pathname).toContain("/calendars");
    if (url.pathname.endsWith("/calendars")) {
      expect(method).toBe("POST");
      return Response.json({ id: "agenda" });
    }
    expect(url.pathname).toContain("/calendars/agenda/events");
    if (method === "GET") {
      if (url.pathname.endsWith("/events")) {
        expect(google).toBe(false);
        expect(url.searchParams.get("$filter")).toContain(copy);
        return Response.json({ value: stored ? [{ id: remoteId }] : [] });
      }
      expect(url.pathname.endsWith(`/${remoteId}`)).toBe(true);
      return stored ? Response.json(stored) : new Response(null, { status: 404 });
    }
    writes.push(method);
    if (method === "DELETE") {
      stored = null;
      return new Response(null, { status: 204 });
    }
    const data = JSON.parse(String(options.body));
    if (method === "POST") {
      expect(stored).toBeNull();
      expect(google ? data.id : data.transactionId).toBe(google ? remoteId : copy);
    } else {
      expect(method).toBe("PATCH");
      expect(url.pathname.endsWith(`/${remoteId}`)).toBe(true);
      expect(options.headers).toMatchObject({ "If-Match": "v1" });
    }
    stored = { ...stored, ...data, id: remoteId, [google ? "etag" : "@odata.etag"]: "v1" };
    return Response.json(stored);
  });
  vi.stubGlobal("fetch", http);
  return {
    api: new CalendarProvider(provider, "mock", origin), writes, remoteId, http,
    stored: () => stored, tamper: () => { stored = { id: remoteId }; },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe.each(["google", "microsoft"] as const)("Copias %s", (provider) => {
  it("usa calendario separado y conserva una única copia al repetir, mover y cancelar", async () => {
    const { api, remoteId, stored, writes } = fake(provider);
    const id = await api.createCalendar();
    expect(await api.reconcile(id, initial)).toEqual({ id: remoteId, version: "v1" });
    const row = JSON.stringify(stored());
    expect(row).toContain(`${origin}/e/${content.occurrenceId}`);
    expect(row).toContain(content.timezone);
    expect(row).not.toMatch(/attendees|recurrence|groups|note/);
    // Acuse inicial perdido: aún sin ID local debe localizar la misma copia.
    expect((await api.reconcile(id, initial))?.id).toBe(remoteId);
    const moved = { ...initial, external_event_id: remoteId, content: {
      ...content, location: "Salón B", startsAt: "2030-01-01T20:00:00Z",
    } };
    expect((await api.reconcile(id, moved))?.id).toBe(remoteId);
    expect(JSON.stringify(stored())).toContain("Salón B");
    expect(JSON.stringify(stored())).toContain(provider === "google" ? "T20:00" : "T17:00");
    await api.reconcile(id, { ...moved, content: null });
    await api.reconcile(id, { ...moved, content: null });
    expect(stored()).toBeNull();
    expect(writes).toEqual(["POST", "PATCH", "PATCH", "DELETE"]);
  });

  it("recupera el POST sin acuse aunque ya no vaya y nunca borra eventos ajenos", async () => {
    const { api, writes, tamper } = fake(provider);
    await api.reconcile("agenda", initial);
    tamper();
    await expect(api.reconcile("agenda", { ...initial, content: null })).rejects.toThrow(/propiedad/);
    expect(writes).toEqual(["POST"]);
    const retry = fake(provider);
    await retry.api.reconcile("agenda", initial);
    await retry.api.reconcile("agenda", { ...initial, content: null });
    expect(retry.writes).toEqual(["POST","DELETE"]);
  });

  it("usa fechas locales y fin exclusivo en un día completo", async () => {
    const { api, stored } = fake(provider);
    await api.reconcile("agenda", { ...initial, content: { ...content, allDay: true } });
    expect(stored()).toMatchObject(provider === "google"
      ? { start: { date: "2030-01-01" }, end: { date: "2030-01-02" } }
      : { isAllDay: true, start: { dateTime: "2030-01-01T00:00:00" }, end: { dateTime: "2030-01-02T00:00:00" } });
  });

  it("revalida Voy después de leer al proveedor y conserva altas de resultado incierto", async () => {
    const { api, writes } = fake(provider);
    expect(await api.reconcile("agenda", initial, async () => false)).toBeUndefined();
    await expect(api.reconcile("agenda", { ...initial, content: null, uncertain: true }))
      .rejects.toThrow(/confirmación/);
    expect(writes).toHaveLength(0);
  });

  it("no marca completadas las operaciones con errores temporales ni permisos revocados", async () => {
    const { api, http, writes } = fake(provider);
    http.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(api.reconcile("agenda", initial)).rejects.toThrow(/503/);
    http.mockResolvedValueOnce(Response.json({}, { status: 403 }));
    await expect(api.reconcile("agenda", initial)).rejects.toBeInstanceOf(Reconnect);
    expect(writes).toHaveLength(0);
  });
});
