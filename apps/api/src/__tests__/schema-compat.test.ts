import { describe, expect, it } from "vitest";
import { missingVenueSchema } from "../lib/schema-compat.js";

describe("missingVenueSchema", () => {
  it("reconoce la columna kind ausente que hoy corta el alta con lugar", () => {
    expect(missingVenueSchema({ code: "42703", message: "column venues.kind does not exist" })).toBe(true);
    expect(
      missingVenueSchema({
        code: "PGRST204",
        message: "Could not find the 'kind' column of 'venues' in the schema cache",
      }),
    ).toBe(true);
    expect(
      missingVenueSchema({
        code: "PGRST205",
        message: "Could not find the table 'public.venue_follows' in the schema cache",
      }),
    ).toBe(true);
  });

  it("no oculta un error real de escritura", () => {
    expect(missingVenueSchema(null)).toBe(false);
    expect(missingVenueSchema({ code: "42501", message: "permission denied for table venues" })).toBe(false);
    expect(missingVenueSchema({ code: "23505", message: "duplicate key value" })).toBe(false);
  });
});
