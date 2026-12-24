import { loadConfig } from "../config.js";
import { log } from "../lib/logger.js";

let lastCheck = 0;
const CHECK_EVERY_MS = 60 * 60 * 1000;

export async function maybeRunCatalogSync(): Promise<void> {
  if (Date.now() - lastCheck < CHECK_EVERY_MS && lastCheck !== 0) return;
  lastCheck = Date.now();
  const env = loadConfig();
  const headers = {
    Authorization: `Bearer ${env.CATALOG_INTERNAL_TOKEN}`,
    Accept: "application/json",
  };

  try {
    const statusRes = await fetch(`${env.API_URL.replace(/\/$/, "")}/api/internal/catalog/status`, { headers });
    if (!statusRes.ok) {
      log("warn", "No se pudo leer el estado del catálogo", { status: statusRes.status });
      return;
    }
    const status = (await statusRes.json()) as { lastRunAt?: string | null };
    const last = status.lastRunAt ? Date.parse(status.lastRunAt) : 0;
    const due = Date.now() - last >= env.CATALOG_SYNC_INTERVAL_HOURS * 60 * 60 * 1000;
    if (!due) return;

    const syncRes = await fetch(`${env.API_URL.replace(/\/$/, "")}/api/internal/catalog/sync`, {
      method: "POST",
      headers,
    });
    if (!syncRes.ok) {
      const body = await syncRes.text();
      log("error", "Falló la sincronización diaria del catálogo", { status: syncRes.status, body: body.slice(0, 300) });
      return;
    }
    const result = (await syncRes.json()) as Record<string, unknown>;
    log("info", "Catálogo sincronizado", result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log("warn", "La sincronización del catálogo no está disponible", { error: message });
  }
}
