import pg from "pg";
import { env } from "../config.js";

const queues = new Map<string, Promise<void>>();

async function withProcessLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = queues.get(key) ?? Promise.resolve();
  const queued = previous.then(() => current);
  queues.set(key, queued);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (queues.get(key) === queued) queues.delete(key);
  }
}

/** Serializa altas del mismo plan. El lock de Postgres cubre varias instancias; el de proceso cubre un solo nodo. */
export async function withAdvisoryLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return withProcessLock(key, async () => {
    if (!env.DATABASE_URL) return fn();
    const client = new pg.Client({ connectionString: env.DATABASE_URL });
    await client.connect();
    try {
      await client.query("select pg_advisory_lock(hashtext($1))", [key]);
      return await fn();
    } finally {
      try {
        await client.query("select pg_advisory_unlock(hashtext($1))", [key]);
      } catch {
        // La conexión se cierra igual y Postgres suelta el lock.
      }
      await client.end();
    }
  });
}

export function eventCreateLockKey(input: {
  title?: string | null;
  startsAt?: string | null;
  venueId?: string | null;
  locationLabel?: string | null;
  onlineUrl?: string | null;
}): string {
  const title = (input.title ?? "").trim().toLowerCase();
  const startsAt = (input.startsAt ?? "").slice(0, 16);
  const place = (input.venueId || input.locationLabel || input.onlineUrl || "").trim().toLowerCase();
  return `event-create:${title}:${startsAt}:${place}`;
}
