import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Valida la sesión contra Supabase una sola vez por render, aunque la pidan el menú, la página y las consultas. */
export const currentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});
