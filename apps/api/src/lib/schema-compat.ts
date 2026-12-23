type SchemaError = { code?: string; message?: string } | null | undefined;

/** PostgREST answers these when the API asks for a venues column or table the database does not have yet. */
export function missingVenueSchema(error: SchemaError) {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return /does not exist|schema cache/i.test(message);
}
