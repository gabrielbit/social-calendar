import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { loadConfig } from "../config.js";
import { decryptTokens } from "../lib/crypto.js";
import { getSupabase } from "../lib/supabase.js";
import { CalendarProvider, Expired, Reconnect, type Provider, type Task } from "./calendar-provider.js";

type Connection = {
  id: string;
  provider: Provider;
  status: "active" | "disconnecting";
  cleanup_requested: boolean;
  encrypted_tokens: string;
  external_calendar_id: string | null;
};
const tokenSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
});
type Tokens = z.infer<typeof tokenSchema>;

function seal(tokens: Tokens) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(loadConfig().TOKEN_ENCRYPTION_KEY, "hex"), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(tokens)), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

async function refresh(provider: Provider, tokens: Tokens): Promise<Tokens> {
  const env = loadConfig();
  const google = provider === "google";
  const client = google ? env.GOOGLE_CLIENT_ID : env.MICROSOFT_CLIENT_ID;
  const secret = google ? env.GOOGLE_CLIENT_SECRET : env.MICROSOFT_CLIENT_SECRET;
  if (!client || !secret) throw new Error("Proveedor de calendario no configurado");
  const res = await fetch(google ? "https://oauth2.googleapis.com/token"
    : "https://login.microsoftonline.com/common/oauth2/v2.0/token", {
    method: "POST", signal: AbortSignal.timeout(12_000), redirect: "error",
    body: new URLSearchParams({
      client_id: client, client_secret: secret,
      grant_type: "refresh_token", refresh_token: tokens.refreshToken,
    }),
  });
  const data = await res.json() as {
    error?: string; access_token?: string; refresh_token?: string; expires_in?: number;
  };
  if (data.error === "invalid_grant" || data.error === "interaction_required") throw new Reconnect();
  if (!res.ok || !data.access_token) throw new Error("No se pudo renovar el permiso de calendario");
  return {
    accessToken: data.access_token, refreshToken: data.refresh_token ?? tokens.refreshToken,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

async function revoke(provider: Provider, tokens: Tokens) {
  // Microsoft no ofrece revocación delegada limitada a una aplicación;
  // nunca cerrar todas las sesiones de la persona.
  if (provider !== "google") return;
  const res = await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12_000),
    body: new URLSearchParams({ token: tokens.refreshToken }),
  });
  if (!res.ok && res.status !== 400) throw new Error("Revocación pendiente");
}

async function rpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await getSupabase().rpc(name, args);
  if (error) throw new Error(`No se pudo completar ${name}`);
  return data as T;
}

export async function syncCalendar(connectionId: string) {
  const env = loadConfig();
  if (!env.CALENDAR_SYNC_ENABLED) return;
  const lease = { p_connection: connectionId, p_lease: randomUUID() };
  const connection = await rpc<Connection | null>("calendar_claim", lease);
  if (!connection) return;

  async function save(fields: Record<string, unknown>) {
    const { data, error } = await getSupabase().from("calendar_connections")
      .update(fields).eq("id", connectionId).eq("lease_id", lease.p_lease)
      .gt("lease_until", new Date().toISOString()).select("id").maybeSingle();
    if (error || !data) throw new Error("No se pudo guardar la conexión");
  }

  const release: Record<string, unknown> = { lease_id: null, lease_until: null };
  const stopping = connection.status === "disconnecting";
  try {
    if (!connection.encrypted_tokens) {
      if (!stopping || connection.cleanup_requested) throw new Reconnect();
      Object.assign(release, { status: "disconnected", manual_cleanup: true });
      return;
    }
    let tokens = tokenSchema.parse(JSON.parse(decryptTokens(connection.encrypted_tokens)));
    if (!stopping || connection.cleanup_requested) {
      let refreshed = false;
      const renew = async () => {
        tokens = await refresh(connection.provider, tokens);
        await save({ encrypted_tokens: seal(tokens) });
        refreshed = true;
      };
      if (tokens.expiresAt < Date.now() + 60_000) await renew();
      // Limitar cada pase permite que otras conexiones compartan el worker.
      for (let i = 0; i <= 25; i++) {
        const api = new CalendarProvider(connection.provider, tokens.accessToken, env.APP_URL);
        try {
          if (!connection.external_calendar_id && !stopping) {
            connection.external_calendar_id = await api.createCalendar();
            await save({ external_calendar_id: connection.external_calendar_id });
          }
          const task = await rpc<Task | null>("calendar_next", lease);
          if (!task) break;
          if (i === 25) {
            const { error } = await getSupabase().from("outbox_jobs").insert({
              job_type: "calendar_sync", payload: { connectionId },
            });
            if (error) throw new Error("Reconciliación pendiente");
            return;
          }
          if (!connection.external_calendar_id) throw new Reconnect();
          const result = await api.reconcile(connection.external_calendar_id, task, () =>
            rpc<boolean>("calendar_prepare", { ...lease, p_sync: task.sync_id, p_version: task.version }));
          if (result === undefined) continue;
          await rpc("calendar_record", {
            ...lease, p_sync: task.sync_id, p_external: result?.id ?? null,
            p_etag: result?.version ?? null, p_version: task.version, p_start: task.content?.startsAt ?? null,
          });
        } catch (error) {
          if (!(error instanceof Expired)) throw error;
          if (refreshed) throw new Reconnect();
          await renew();
          i--;
        }
      }
    }
    if (stopping) {
      await revoke(connection.provider, tokens);
      Object.assign(release, {
        status: "disconnected", encrypted_tokens: "", cleanup_requested: false,
        manual_cleanup: !connection.cleanup_requested,
      });
    }
    release.updated_at = new Date().toISOString();
  } catch (error) {
    if (error instanceof Reconnect) {
      Object.assign(release, { status: "reconnect", manual_cleanup: true, encrypted_tokens: "" });
    } else {
      // No pasar datos de OAuth, cuerpo de la ficha ni respuestas remotas al log/outbox.
      throw new Error("Sincronización de calendario pendiente; se reintentará");
    }
  } finally {
    await save(release);
  }
}
