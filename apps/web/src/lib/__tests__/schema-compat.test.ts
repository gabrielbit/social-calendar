import assert from "node:assert/strict";
import { test } from "node:test";
import { missingVenueSchema } from "../schema-compat";

test("reconoce una columna o tabla de lugares que todavía no está en la base", () => {
  assert.equal(missingVenueSchema({ code: "42703", message: "column venues.slug does not exist" }), true);
  assert.equal(missingVenueSchema({ code: "PGRST204", message: "Could not find the 'avatar_url' column" }), true);
  assert.equal(
    missingVenueSchema({
      code: "PGRST205",
      message: "Could not find the table 'public.venue_follows' in the schema cache",
    }),
    true,
  );
  assert.equal(missingVenueSchema({ message: "column venues_2.slug does not exist" }), true);
});

test("no oculta un error real de lectura", () => {
  assert.equal(missingVenueSchema(null), false);
  assert.equal(missingVenueSchema({ code: "42501", message: "permission denied for table venues" }), false);
  assert.equal(missingVenueSchema({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }), false);
});
