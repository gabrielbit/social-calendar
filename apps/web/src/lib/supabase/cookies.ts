// @supabase/ssr 0.6.1 escribe 400 días. El valor cubre el mínimo de un año.
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 400;

export const authCookieOptions = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: AUTH_COOKIE_MAX_AGE,
};
