export type MigrationFile = {
  version: string;
  name: string;
  filename: string;
};

const FILE_RE = /^(\d{14})_(.+)\.sql$/;

export function parseMigrationFilename(filename: string): MigrationFile | null {
  const match = FILE_RE.exec(filename);
  if (!match?.[1] || !match[2]) return null;
  return { version: match[1], name: match[2], filename };
}

export function listMigrationFiles(filenames: string[]): MigrationFile[] {
  return filenames
    .map(parseMigrationFilename)
    .filter((file): file is MigrationFile => file !== null)
    .sort((a, b) => a.version.localeCompare(b.version));
}

export function pendingMigrations(files: MigrationFile[], applied: Iterable<string>): MigrationFile[] {
  const done = new Set(applied);
  return files.filter((file) => !done.has(file.version));
}

/** Marca como aplicadas las migraciones viejas, en orden, hasta la primera que todavía no está en la base. */
export function baselineVersions(
  files: MigrationFile[],
  appliedBySentinel: Record<string, boolean>,
): { baseline: string[]; pending: string[] } {
  const baseline: string[] = [];
  for (const file of files) {
    if (appliedBySentinel[file.version] !== true) break;
    baseline.push(file.version);
  }

  const pending = files.slice(baseline.length).map((file) => file.version);
  for (const version of pending) {
    if (appliedBySentinel[version] === true) {
      throw new Error(
        `La base tiene ${version} pero le falta una migración anterior. Revisá el esquema a mano antes de seguir.`,
      );
    }
  }

  return { baseline, pending };
}
