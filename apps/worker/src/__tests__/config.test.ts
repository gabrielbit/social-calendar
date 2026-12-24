import { afterEach, expect, it } from "vitest";
import { loadConfig, resetConfigForTests } from "../config.js";

const keys = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CALENDAR_SYNC_ENABLED",
  "TOKEN_ENCRYPTION_KEY",
  "GOOGLE_TOKEN_ENCRYPTION_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
] as const;

const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    const value = previous[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetConfigForTests();
});

it("activa la sincronización con la clave documentada aunque falte el flag", () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  delete process.env.CALENDAR_SYNC_ENABLED;
  delete process.env.TOKEN_ENCRYPTION_KEY;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "cd".repeat(32);
  process.env.GOOGLE_CLIENT_ID = "google-id";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  resetConfigForTests();

  const env = loadConfig();
  expect(env.CALENDAR_SYNC_ENABLED).toBe(true);
  expect(env.TOKEN_ENCRYPTION_KEY).toBe("cd".repeat(32));
});

it("deja la sincronización apagada si CALENDAR_SYNC_ENABLED es false", () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  process.env.CALENDAR_SYNC_ENABLED = "false";
  process.env.TOKEN_ENCRYPTION_KEY = "cd".repeat(32);
  process.env.GOOGLE_CLIENT_ID = "google-id";
  process.env.GOOGLE_CLIENT_SECRET = "google-secret";
  resetConfigForTests();

  expect(loadConfig().CALENDAR_SYNC_ENABLED).toBe(false);
});
