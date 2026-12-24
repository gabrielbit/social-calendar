import { calendarEncryptionKey, calendarSyncEnabled } from "@agenda/domain";
import { z } from "zod";

const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  CALENDAR_SYNC_ENABLED: z.boolean(),
  TOKEN_ENCRYPTION_KEY: z.string().default(""),
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  APP_URL: z.string().url().default("http://localhost:3000"),
  API_URL: z.string().url().default("http://localhost:3001"),
  CATALOG_INTERNAL_TOKEN: z.string().min(8).default("dev-catalog-token"),
  CATALOG_SYNC_INTERVAL_HOURS: z.coerce.number().positive().default(24),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(15_000),
  WORKER_BATCH_SIZE: z.coerce.number().int().positive().max(100).default(10),
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  AI_INTERNAL_TOKEN: z.string().min(8).default("dev-ai-token"),
  SEARCH_INDEX_BATCH_SIZE: z.coerce.number().int().positive().max(32).default(8),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
}).refine((env) => !env.CALENDAR_SYNC_ENABLED || /^[0-9a-f]{64}$/i.test(env.TOKEN_ENCRYPTION_KEY),
  "La sincronización requiere TOKEN_ENCRYPTION_KEY de 32 bytes en hex");

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadConfig(): Env {
  if (cached) return cached;
  const calendarKey = calendarEncryptionKey(process.env);
  const parsed = envSchema.safeParse({
    ...process.env,
    CALENDAR_SYNC_ENABLED: calendarSyncEnabled(process.env),
    TOKEN_ENCRYPTION_KEY: calendarKey ?? process.env.TOKEN_ENCRYPTION_KEY ?? "",
  });
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Config inválida: ${details}`);
  }
  cached = parsed.data;
  return parsed.data;
}

export function resetConfigForTests(): void {
  cached = null;
}
