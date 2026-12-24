import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../config.js";
import { createServiceClient } from "../lib/supabase.js";

export const providers = ["google", "microsoft"] as const;
type Provider = (typeof providers)[number];

function config(provider: Provider) {
  const google = provider === "google";
  const clientId = google ? env.GOOGLE_CLIENT_ID : env.MICROSOFT_CLIENT_ID;
  const secret = google ? env.GOOGLE_CLIENT_SECRET : env.MICROSOFT_CLIENT_SECRET;
  const key = env.TOKEN_ENCRYPTION_KEY;
  if (!env.CALENDAR_SYNC_ENABLED || !clientId || !secret || !key || !/^[a-f0-9]{64}$/i.test(key)) {
    return null;
  }
  return {
    clientId, secret, key,
    redirect: new URL(`/auth/${provider}-calendar/callback`, env.APP_URL).href,
    authorize: google ? "https://accounts.google.com/o/oauth2/v2/auth"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: google ? "https://oauth2.googleapis.com/token"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    identity: google ? "https://openidconnect.googleapis.com/v1/userinfo"
      : "https://graph.microsoft.com/oidc/userinfo",
    scope: google ? "openid email https://www.googleapis.com/auth/calendar.app.created"
      : "openid email offline_access https://graph.microsoft.com/Calendars.ReadWrite",
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

function requireConfig(provider: Provider) {
  return config(provider) ?? fail("Calendario no disponible.", 503);
}

function digest(text: string) {
  return createHash("sha256").update(text).digest("base64url");
}

export function encryptCalendarTokens(key: string, tokens: {
  accessToken: string; refreshToken: string; expiresAt: number;
}) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(tokens)), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

export function calendarAvailability() {
  return {
    google: Boolean(config("google")),
    microsoft: Boolean(config("microsoft")),
  };
}

export async function calendarStatus(userId: string, occurrenceId?: string) {
  const available = providers.filter((provider) => config(provider));
  if (!available.length) return { available };
  const { data, error } = await createServiceClient().rpc("calendar_status_for", {
    p_user: userId, p_occurrence: occurrenceId ?? null,
  });
  if (error || !data) fail("No se pudo consultar el calendario.", 503);
  return { ...data, available };
}

export async function dismissOffer(userId: string) {
  if (!env.CALENDAR_SYNC_ENABLED) fail("Calendario no disponible.", 503);
  const { error } = await createServiceClient().from("calendar_dismissals").upsert({ user_id: userId });
  if (error) fail("No se pudo ocultar la sugerencia.", 503);
  return { dismissed: true };
}

export async function startCalendar(
  userId: string, provider: Provider, email: string, syncGoing: boolean, occurrenceId?: string,
) {
  const cfg = requireConfig(provider);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const { error } = await createServiceClient().from("calendar_authorizations").upsert({
    user_id: userId, provider, state_hash: digest(state), verifier, account_email: email.toLowerCase(),
    occurrence_id: occurrenceId ?? null, sync_going: syncGoing,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  }, { onConflict: "user_id,provider" });
  if (error) fail("No se pudo iniciar la conexión.", 503);
  const params = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.redirect, response_type: "code",
    scope: cfg.scope, login_hint: email, state,
    code_challenge: digest(verifier), code_challenge_method: "S256",
    ...(provider === "google" ? { access_type: "offline", prompt: "consent" } : { prompt: "consent" }),
  });
  return { url: `${cfg.authorize}?${params}` };
}

export async function finishCalendar(userId: string, provider: Provider, state: string, code?: string) {
  const cfg = requireConfig(provider);
  const db = createServiceClient();
  // DELETE RETURNING impide que dos callbacks consuman el mismo desafío.
  const { data: auth, error } = await db.from("calendar_authorizations").delete()
    .eq("user_id", userId).eq("provider", provider).eq("state_hash", digest(state))
    .gt("expires_at", new Date().toISOString()).select("verifier,account_email,occurrence_id,sync_going").maybeSingle();
  if (error || !auth) fail("Autorización inválida o vencida. Volvé a empezar.");
  const destination = auth.occurrence_id ? `/e/${auth.occurrence_id}` : "/settings";
  if (!code) {
    if (auth.occurrence_id) await dismissOffer(userId);
    return { destination, result: "cancelled" };
  }

  try {
    const response = await fetch(cfg.token, {
      method: "POST", signal: AbortSignal.timeout(12_000), redirect: "error",
      body: new URLSearchParams({
        code, code_verifier: auth.verifier, grant_type: "authorization_code",
        client_id: cfg.clientId, client_secret: cfg.secret, redirect_uri: cfg.redirect,
      }),
    });
    if (!response.ok) return { destination, result: "error" };
    const tokens = await response.json() as {
      access_token?: string; refresh_token?: string; expires_in?: number;
    };
    if (!tokens.access_token || !tokens.refresh_token) return { destination, result: "error" };

    // La identidad proviene del endpoint OIDC autenticado, nunca de datos del cliente.
    const identity = await fetch(cfg.identity, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(12_000), redirect: "error",
    });
    if (!identity.ok) return { destination, result: "error" };
    const profile = await identity.json() as { sub?: string; email?: string; email_verified?: boolean };
    if (!profile.sub || profile.email_verified === false || profile.email?.toLowerCase() !== auth.account_email) {
      return { destination, result: "account" };
    }
    const { data, error: saveError } = await db.rpc("calendar_connect", {
      p_user: userId, p_provider: provider, p_account: profile.sub, p_email: auth.account_email,
      p_tokens: encryptCalendarTokens(cfg.key, {
        accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
        expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      }),
      p_sync_going: auth.sync_going !== false,
    });
    return { destination, result: saveError ? "error" : data ? "connected" : "busy" };
  } catch {
    return { destination, result: "error" };
  }
}

export async function setGoingSync(userId: string, provider: Provider, enabled: boolean) {
  requireConfig(provider);
  const { data, error } = await createServiceClient().from("calendar_connections").update({
    sync_going: enabled, updated_at: new Date().toISOString(),
  }).eq("user_id", userId).eq("provider", provider).in("status", ["active", "reconnect"])
    .select("sync_going").maybeSingle();
  if (error || !data) fail("No se pudo actualizar el alta automática.", 409);
  return { syncGoing: data.sync_going };
}

export async function disconnectCalendar(userId: string, provider: Provider, cleanup: boolean) {
  requireConfig(provider);
  const db = createServiceClient();
  const { data, error } = await db.from("calendar_connections").update({
    status: "disconnecting", cleanup_requested: cleanup, updated_at: new Date().toISOString(),
  }).eq("user_id", userId).eq("provider", provider).in("status", ["active","reconnect"])
    .select("status").maybeSingle();
  if (error || !data) fail("No se pudo solicitar la desconexión.", 409);
  return data;
}

/** Compatibilidad para llamadores anteriores; la cola ya es transaccional en SQL. */
export async function enqueueGoogleSyncJob(_payload: {
  userId: string; rsvpId: string; occurrenceId: string; status: "going" | "not_going";
}) {
  return { queued: false };
}
