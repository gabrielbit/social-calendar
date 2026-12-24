import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { baselineVersions, listMigrationFiles, pendingMigrations } from "../migrate/plan.js";
import { resolveDatabaseUrl } from "../migrate/run.js";
import { MIGRATION_SENTINELS } from "../migrate/sentinels.js";

const files = listMigrationFiles([
  "20260919120000_init.sql",
  "20261220001500_group_series.sql",
  "20261224120000_catalog_admin.sql",
  "readme.md",
]);

describe("plan de migraciones", () => {
  it("ordena los archivos y deja afuera lo que no es una migración", () => {
    expect(files.map((file) => file.version)).toEqual(["20260919120000", "20261220001500", "20261224120000"]);
  });

  it("aplica solo lo que falta", () => {
    expect(pendingMigrations(files, ["20260919120000"]).map((file) => file.filename)).toEqual([
      "20261220001500_group_series.sql",
      "20261224120000_catalog_admin.sql",
    ]);
  });

  it("en una base ya usada marca lo viejo y deja pendiente lo nuevo", () => {
    expect(
      baselineVersions(files, {
        "20260919120000": true,
        "20261220001500": false,
        "20261224120000": false,
      }),
    ).toEqual({
      baseline: ["20260919120000"],
      pending: ["20261220001500", "20261224120000"],
    });
  });

  it("no adivina si una migración nueva está y falta una anterior", () => {
    expect(() =>
      baselineVersions(files, {
        "20260919120000": true,
        "20261220001500": false,
        "20261224120000": true,
      }),
    ).toThrow(/migración anterior/);
  });

  it("lee DATABASE_URL o un alias de Postgres", () => {
    const previous = {
      DATABASE_URL: process.env.DATABASE_URL,
      SUPABASE_DB_URL: process.env.SUPABASE_DB_URL,
      POSTGRES_URL: process.env.POSTGRES_URL,
      DATABASE_PRIVATE_URL: process.env.DATABASE_PRIVATE_URL,
    };
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_DB_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.DATABASE_PRIVATE_URL;
    expect(resolveDatabaseUrl()).toBeNull();
    process.env.POSTGRES_URL = "postgres://example";
    expect(resolveDatabaseUrl()).toBe("postgres://example");
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("cada archivo de supabase/migrations tiene sentinel", () => {
    const dir = resolve(import.meta.dirname, "../../../../supabase/migrations");
    const onDisk = listMigrationFiles(readdirSync(dir));
    expect(onDisk.length).toBeGreaterThan(0);
    expect(onDisk.filter((file) => !MIGRATION_SENTINELS[file.version]).map((file) => file.filename)).toEqual([]);
  });
});
