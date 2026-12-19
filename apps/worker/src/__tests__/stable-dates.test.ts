import { beforeEach, describe, expect, it, vi } from "vitest";
import { regenerateOccurrences } from "../jobs/regenerate-occurrences.js";

const { maybeSingle, rpc } = vi.hoisted(() => ({ maybeSingle: vi.fn(), rpc: vi.fn() }));
vi.mock("../lib/supabase.js", () => ({
  getSupabase: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
    rpc,
  }),
}));
vi.mock("../lib/logger.js", () => ({ log: vi.fn() }));

const event = {
  id: "event",
  starts_at: "2030-03-01T19:00:00.000Z",
  ends_at: "2030-03-01T20:00:00.000Z",
  rrule: "FREQ=WEEKLY;COUNT=3",
  updated_at: "2030-03-02T12:00:00.000Z",
  editorial_status: "published",
  all_day: false,
  timezone: "America/Argentina/Buenos_Aires",
};

describe("regeneración de fechas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(event.updated_at));
    return () => { vi.useRealTimers(); };
  });

  it("envía solo fechas futuras, versión exacta y ninguna edición, y cuenta solo altas reales", async () => {
    maybeSingle.mockResolvedValue({ data: event });
    rpc.mockResolvedValueOnce({ data: { inserted: 1 } }).mockResolvedValueOnce({ data: { inserted: 0 } });
    expect(await regenerateOccurrences(event.id)).toBe(1);
    expect(await regenerateOccurrences(event.id)).toBe(0);
    expect(rpc).toHaveBeenCalledWith("save_event_schedule", {
      p_event_id: event.id,
      p_version: event.updated_at,
      p_rows: [
        expect.objectContaining({ starts_at: "2030-03-08T19:00:00.000Z" }),
        expect.objectContaining({ starts_at: "2030-03-15T19:00:00.000Z" }),
      ],
    });
  });

  it("no escribe si la serie se canceló", async () => {
    maybeSingle.mockResolvedValue({ data: { ...event, editorial_status: "cancelled" } });
    expect(await regenerateOccurrences(event.id)).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("si hubo una edición concurrente devuelve el error al procesador para reintentar", async () => {
    maybeSingle.mockResolvedValue({ data: event });
    rpc.mockResolvedValue({ error: { message: "El plan cambió" } });
    await expect(regenerateOccurrences(event.id)).rejects.toThrow("El plan cambió");
  });
});
