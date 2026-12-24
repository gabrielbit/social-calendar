import { buildApp } from "./app.js";
import { env } from "./config.js";
import { createServiceClient } from "./lib/supabase.js";
import { resolveDatabaseUrl, runMigrations } from "./migrate/run.js";
import { ensureFirstAdmin } from "./services/catalog-admin.js";
import { ensurePlatformPublisher, reassignCatalogFromSources } from "./services/catalog-publisher.js";
import { calendarAvailability } from "./services/calendar-sync.js";

async function bootstrapCatalog(log: { info: (obj: unknown, msg?: string) => void; warn: (obj: unknown, msg?: string) => void }) {
  try {
    const publisher = await ensurePlatformPublisher();
    await ensureFirstAdmin();
    const { data } = await createServiceClient()
      .from("app_settings")
      .select("value")
      .eq("key", "catalog_reassigned_at")
      .maybeSingle();
    if (data?.value) {
      log.info({ publisher: publisher.slug }, "Catálogo listo");
      return;
    }
    const result = await reassignCatalogFromSources(publisher.id);
    log.info({ publisher: publisher.slug, moved: result.moved }, "Catálogo reasignado");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn({ error: message }, "No se pudo preparar el catálogo al arrancar");
  }
}

async function migrateOnBoot(log: { info: (obj: unknown, msg?: string) => void; warn: (obj: unknown, msg?: string) => void }) {
  if (!resolveDatabaseUrl()) {
    log.warn({}, "DATABASE_URL no está: no corrí las migraciones");
    return;
  }
  const result = await runMigrations({
    info: (message) => log.info({}, message),
    warn: (message) => log.warn({}, message),
  });
  log.info({ applied: result.applied, baseline: result.baseline }, "Migraciones al día");
}

async function main() {
  const app = await buildApp();
  const port = env.PORT;
  const host = "::";

  await migrateOnBoot(app.log);
  await app.listen({ port, host });
  app.log.info(`API listening on ${host}:${port}`);
  const calendar = calendarAvailability();
  app.log.info({ calendar }, calendar.google || calendar.microsoft
    ? "Calendario disponible"
    : "Calendario no disponible: faltan credenciales OAuth o una clave hex de 64 caracteres");
  await bootstrapCatalog(app.log);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
