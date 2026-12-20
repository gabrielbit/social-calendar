export const config = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "",
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
  apiUrl: (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3001").replace(/\/$/, ""),
  appUrl: (process.env.EXPO_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  demo: process.env.EXPO_PUBLIC_DEMO === "1",
};

export function isConfigured() {
  return Boolean(config.supabaseUrl && config.supabaseAnonKey);
}

export const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";
