import { config as loadDotenv } from "dotenv";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { calendarEncryptionKey, calendarSyncEnabled } from "@agenda/domain";

const here = dirname(fileURLToPath(import.meta.url));
const candidates = [
  resolve(here, "../../../.env"), // monorepo root when running from apps/api/src|dist
  resolve(here, "../../.env"),
  resolve(process.cwd(), ".env"),
  resolve(process.cwd(), "../../.env"),
];
for (const path of process.env.VITEST ? [] : candidates) {
  if (existsSync(path)) {
    loadDotenv({ path, override: false });
  }
}

// Compat with root .env naming
if (!process.env.PORT && process.env.API_PORT) {
  process.env.PORT = process.env.API_PORT;
}
if (!process.env.APP_URL) {
  process.env.APP_URL = "http://localhost:3000";
}
if (!process.env.CORS_ORIGIN) {
  process.env.CORS_ORIGIN = "http://localhost:3000";
}

const EnvSchema = z.object({
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().url().optional(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  CALENDAR_SYNC_ENABLED: z.boolean(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().min(1).optional(),
  GOOGLE_MAPS_HTTP_REFERER: z.string().url().optional(),
  APP_URL: z.string().url(),
  CORS_ORIGIN: z.string().min(1),
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  AI_INTERNAL_TOKEN: z.string().min(8).default("dev-ai-token"),
  ANTHROPIC_API_KEY: z.string().optional(),
  CATALOG_INTERNAL_TOKEN: z.string().min(8).default("dev-catalog-token"),
});

export type Env = z.infer<typeof EnvSchema>;

function parseEnv(): Env {
  const calendarKey = calendarEncryptionKey(process.env);
  const result = EnvSchema.safeParse({
    ...process.env,
    CALENDAR_SYNC_ENABLED: calendarSyncEnabled(process.env),
    TOKEN_ENCRYPTION_KEY: calendarKey ?? process.env.TOKEN_ENCRYPTION_KEY,
  });
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

export const env = parseEnv();

export function corsOrigins(raw: string): string[] {
  const origins = raw.split(",").map((value) => value.trim()).filter(Boolean);
  const expanded: string[] = [];
  for (const origin of origins) {
    expanded.push(origin);
    try {
      const url = new URL(origin);
      const port = url.port ? `:${url.port}` : "";
      if (url.hostname === "localhost") {
        expanded.push(`${url.protocol}//127.0.0.1${port}`);
      } else if (url.hostname === "127.0.0.1") {
        expanded.push(`${url.protocol}//localhost${port}`);
      }
    } catch {
      // ignore malformed origin entries
    }
  }
  return [...new Set(expanded)];
}

export function assertGoogleMapsConfigured(): void {
  if (!env.GOOGLE_MAPS_API_KEY) {
    throw Object.assign(
      new Error("Google Maps no está configurado. Falta GOOGLE_MAPS_API_KEY."),
      { statusCode: 503 },
    );
  }
}
