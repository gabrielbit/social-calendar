import { createHash, createDecipheriv } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../config.js";
import { finishCalendar, setGoingSync, startCalendar, calendarStatus, calendarAvailability } from "../services/calendar-sync.js";

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../lib/supabase.js", () => ({ createServiceClient: () => db }));

const key = "7f".repeat(32);
const email = "persona@example.com";
const occurrence = "ab111111-2222-4444-8888-000000000000";
const sha = (value: string) => createHash("sha256").update(value).digest("base64url");

beforeEach(() => {
  Object.assign(env, {
    CALENDAR_SYNC_ENABLED: true, TOKEN_ENCRYPTION_KEY: key, APP_URL: "https://agenda.example.com",
    GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "gs", MICROSOFT_CLIENT_ID: "m", MICROSOFT_CLIENT_SECRET: "ms",
  });
  vi.stubGlobal("fetch", vi.fn());
  db.rpc.mockResolvedValue({ data: true });
  let challenge: Record<string, unknown> | undefined;
  db.from.mockImplementation((table: string) => {
    const matches: Record<string, string> = {};
    return {
      upsert(row: Record<string, unknown>) {
        if (table === "calendar_authorizations") challenge = row;
        return { error: null };
      },
      delete() { return this; },
      eq(k: string, v: string) { matches[k] = v; return this; },
      gt(k: string, v: string) { expect(challenge?.[k] ?? "z").toBeTruthy(); expect(v).toBeTruthy(); return this; },
      select() { return this; },
      in() { return this; },
      update() { return this; },
      maybeSingle() {
        if (!challenge || Object.entries(matches).some(([k,v]) => challenge?.[k] !== v)) return { data: null };
        const data = challenge;
        challenge = undefined;
        return { data };
      },
    };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe.each(["google", "microsoft"] as const)("OAuth %s", (provider) => {
  it("vincula state a usuario/proveedor, usa PKCE y consume una sola vez", async () => {
    const { url } = await startCalendar("user", provider, email, true, occurrence);
    const params = new URL(url).searchParams;
    const state = params.get("state")!;
    expect(state).toHaveLength(43);
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("scope")).toBe(provider === "google"
      ? "openid email https://www.googleapis.com/auth/calendar.app.created"
      : "openid email offline_access https://graph.microsoft.com/Calendars.ReadWrite");
    await expect(finishCalendar("other", provider, state, "code")).rejects.toThrow();
    await expect(finishCalendar("user", provider === "google" ? "microsoft" : "google", state, "code")).rejects.toThrow();
    await expect(finishCalendar("user", provider, "wrong", "code")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ access_token: "test-access", refresh_token: "test-refresh" }))
      .mockResolvedValueOnce(Response.json({ sub: "account", email }));
    const result = await finishCalendar("user", provider, state, "code");
    expect(result).toEqual({ destination: `/e/${occurrence}`, result: "connected" });
    const request = vi.mocked(fetch).mock.calls[0]![1]!.body as URLSearchParams;
    expect(sha(request.get("code_verifier")!)).toBe(params.get("code_challenge"));
    expect(request.get("redirect_uri")).toBe(`https://agenda.example.com/auth/${provider}-calendar/callback`);
    const [name, args] = db.rpc.mock.calls[0]!;
    expect(name).toBe("calendar_connect");
    expect(args.p_sync_going).toBe(true);
    expect(JSON.stringify(args)).not.toContain("test-refresh");
    // Contrato iv.tag.data que usa el worker: clave hexadecimal sin derivación adicional.
    const [iv, tag, bytes] = args.p_tokens.split(".").map((s: string) => Buffer.from(s, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
    decipher.setAuthTag(tag);
    expect(JSON.parse(Buffer.concat([decipher.update(bytes), decipher.final()]).toString()))
      .toMatchObject({ accessToken: "test-access", refreshToken: "test-refresh" });
    await expect(finishCalendar("user", provider, state, "code")).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("no conecta una cuenta distinta ni escribe RSVP si se cancela el permiso", async () => {
    const begin = async () => new URL((await startCalendar("user", provider, email, false, occurrence)).url)
      .searchParams.get("state")!;
    const cancelled = await finishCalendar("user", provider, await begin());
    expect(cancelled).toEqual({ result: "cancelled", destination: `/e/${occurrence}` });
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh" }))
      .mockResolvedValueOnce(Response.json({ sub: "account", email: "other@example.com" }));
    expect((await finishCalendar("user", provider, await begin(), "code")).result).toBe("account");
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.from).not.toHaveBeenCalledWith("event_rsvps");
  });

  it("guarda la elección de alta automática y la aplica al conectar", async () => {
    const { url } = await startCalendar("user", provider, email, false);
    const state = new URL(url).searchParams.get("state")!;
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh" }))
      .mockResolvedValueOnce(Response.json({ sub: "account", email }));
    expect((await finishCalendar("user", provider, state, "code")).result).toBe("connected");
    expect(db.rpc.mock.calls[0]![1].p_sync_going).toBe(false);
  });
});

it("cambia el alta automática solo en una conexión propia activa", async () => {
  const updates: Record<string, unknown>[] = [];
  db.from.mockImplementation((table: string) => {
    const filters: Record<string, unknown> = {};
    return {
      update(row: Record<string, unknown>) { updates.push(row); return this; },
      eq(k: string, v: unknown) { filters[k] = v; return this; },
      in(k: string, v: unknown) { filters[k] = v; return this; },
      select() { return this; },
      maybeSingle() {
        if (table !== "calendar_connections" || filters.user_id !== "user" || filters.provider !== "google") {
          return { data: null };
        }
        return { data: { sync_going: updates.at(-1)?.sync_going } };
      },
    };
  });
  expect(await setGoingSync("user", "google", false)).toEqual({ syncGoing: false });
  expect(updates[0]).toMatchObject({ sync_going: false });
  await expect(setGoingSync("other", "google", true)).rejects.toThrow();
});

it("ofrece Google cuando la sincronización y las credenciales están", () => {
  expect(calendarAvailability()).toEqual({ google: true, microsoft: true });
});

it("no requiere tablas, claves ni OAuth en el piloto", async () => {
  env.CALENDAR_SYNC_ENABLED = false;
  expect(calendarAvailability()).toEqual({ google: false, microsoft: false });
  expect(await calendarStatus("user")).toEqual({ available: [] });
  await expect(startCalendar("user", "google", email, true)).rejects.toThrow();
  await expect(setGoingSync("user", "google", false)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.from).not.toHaveBeenCalled();
});
