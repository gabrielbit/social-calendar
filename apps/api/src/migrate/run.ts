import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { baselineVersions, listMigrationFiles, pendingMigrations, type MigrationFile } from "./plan.js";
import { MIGRATION_SENTINELS } from "./sentinels.js";

const LOCK_KEY = 814_229_017;

export type MigrateLog = {
  info: (message: string) => void;
  warn: (message: string) => void;
};

function migrationsDir(): string {
  if (process.env.MIGRATIONS_DIR) return resolve(process.env.MIGRATIONS_DIR);
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "../../../../supabase/migrations");
}

export function resolveDatabaseUrl(): string | null {
  return (
    process.env.DATABASE_URL ??
    process.env.SUPABASE_DB_URL ??
    process.env.POSTGRES_URL ??
    process.env.DATABASE_PRIVATE_URL ??
    null
  );
}

function databaseUrl(): string {
  const url = resolveDatabaseUrl();
  if (!url) {
    throw new Error(
      "Falta DATABASE_URL. En Railway, pegá la URI de Postgres de Supabase (modo sesión o conexión directa) en el servicio de la API.",
    );
  }
  return url;
}

function sslFor(url: string): pg.ConnectionConfig["ssl"] {
  if (/sslmode=disable/i.test(url)) return undefined;
  if (/localhost|127\.0\.0\.1/.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

async function loadFiles(): Promise<MigrationFile[]> {
  const dir = migrationsDir();
  const files = listMigrationFiles(await readdir(dir));
  if (files.length === 0) throw new Error(`No hay migraciones en ${dir}`);
  const missing = files.filter((file) => !MIGRATION_SENTINELS[file.version]);
  if (missing.length > 0) {
    throw new Error(`Falta el sentinel de ${missing.map((file) => file.filename).join(", ")}`);
  }
  return files;
}

async function ensureHistory(client: pg.Client): Promise<void> {
  await client.query("create schema if not exists supabase_migrations");
  await client.query(`
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    )
  `);
}

async function appliedVersions(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ version: string }>(
    "select version from supabase_migrations.schema_migrations order by version",
  );
  return rows.map((row) => row.version);
}

async function probeSentinels(client: pg.Client, files: MigrationFile[]): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  for (const file of files) {
    const sql = MIGRATION_SENTINELS[file.version];
    if (!sql) throw new Error(`Falta el sentinel de ${file.filename}`);
    const { rows } = await client.query(sql);
    result[file.version] = Boolean(Object.values(rows[0] ?? {})[0]);
  }
  return result;
}

async function markApplied(client: pg.Client, file: MigrationFile): Promise<void> {
  await client.query(
    `insert into supabase_migrations.schema_migrations (version, name)
     values ($1, $2)
     on conflict (version) do nothing`,
    [file.version, file.name],
  );
}

async function applyMigration(client: pg.Client, file: MigrationFile, dir: string, log: MigrateLog): Promise<void> {
  const sql = await readFile(resolve(dir, file.filename), "utf8");
  log.info(`Aplicando ${file.filename}`);
  await client.query("begin");
  try {
    await client.query(sql);
    await markApplied(client, file);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export async function runMigrations(log: MigrateLog = console): Promise<{ applied: string[]; baseline: string[] }> {
  const files = await loadFiles();
  const dir = migrationsDir();
  const client = new pg.Client({
    connectionString: databaseUrl(),
    ssl: sslFor(databaseUrl()),
  });

  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await ensureHistory(client);

    let applied = await appliedVersions(client);
    let baseline: string[] = [];

    if (applied.length === 0) {
      const sentinels = await probeSentinels(client, files);
      const first = files[0];
      if (first && sentinels[first.version]) {
        const plan = baselineVersions(files, sentinels);
        baseline = plan.baseline;
        for (const file of files.filter((item) => baseline.includes(item.version))) {
          await markApplied(client, file);
        }
        log.info(`Historial inicial: ${baseline.length} migraciones ya estaban en la base`);
        applied = await appliedVersions(client);
      }
    }

    const pending = pendingMigrations(files, applied);
    for (const file of pending) {
      await applyMigration(client, file, dir, log);
    }

    if (pending.length === 0) log.info("La base ya tenía todas las migraciones");
    else log.info(`Listo: ${pending.length} migraciones aplicadas`);

    return { applied: pending.map((file) => file.version), baseline };
  } finally {
    try {
      await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]);
    } catch {
      // The connection may already be closed after a failed migration.
    }
    await client.end();
  }
}
