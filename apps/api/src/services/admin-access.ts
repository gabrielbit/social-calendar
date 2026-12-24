import { catalogSchemaError, missingCatalogSchema } from "../lib/schema-compat.js";
import { createServiceClient } from "../lib/supabase.js";

export async function isAdmin(userId: string): Promise<boolean> {
  const { data, error } = await createServiceClient()
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (missingCatalogSchema(error)) throw catalogSchemaError(error);
    throw new Error(error.message);
  }
  return Boolean(data);
}

export async function assertAdmin(userId: string): Promise<void> {
  if (!(await isAdmin(userId))) {
    throw Object.assign(new Error("No tenés acceso al admin"), { statusCode: 403 });
  }
}
