type SchemaError = { code?: string; message?: string } | null | undefined;

/** PostgREST answers these when the API asks for a venues column or table the database does not have yet. */
export function missingVenueSchema(error: SchemaError) {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return /does not exist|schema cache/i.test(message);
}

export function missingCatalogSchema(error: SchemaError) {
  return missingVenueSchema(error);
}

export function catalogSchemaError(error: SchemaError): Error {
  const message = error?.message ?? "";
  if (/venues\.(kind|slug|website_url|owner_id)/i.test(message) || /column venues\./i.test(message)) {
    return Object.assign(new Error("Falta aplicar en la base la migración de lugares."), { statusCode: 503 });
  }
  return Object.assign(new Error("Falta aplicar en la base la migración del catálogo y del admin."), { statusCode: 503 });
}
