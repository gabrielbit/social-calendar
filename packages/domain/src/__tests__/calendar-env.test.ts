import { describe, expect, it } from "vitest";
import { calendarEncryptionKey, calendarSyncEnabled } from "../calendar-env.js";

const key = "ab".repeat(32);
const google = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };

describe("calendar env", () => {
  it("acepta la clave documentada cuando falta TOKEN_ENCRYPTION_KEY", () => {
    expect(calendarEncryptionKey({ GOOGLE_TOKEN_ENCRYPTION_KEY: key })).toBe(key);
    expect(calendarEncryptionKey({ TOKEN_ENCRYPTION_KEY: "no-es-hex", GOOGLE_TOKEN_ENCRYPTION_KEY: key })).toBe(key);
  });

  it("activa el calendario si hay credenciales y la variable no está", () => {
    expect(calendarSyncEnabled({ ...google, GOOGLE_TOKEN_ENCRYPTION_KEY: key })).toBe(true);
  });

  it("respeta el apagado explícito y no activa sin clave válida", () => {
    expect(calendarSyncEnabled({ ...google, TOKEN_ENCRYPTION_KEY: key, CALENDAR_SYNC_ENABLED: "false" })).toBe(false);
    expect(calendarSyncEnabled({ ...google, GOOGLE_TOKEN_ENCRYPTION_KEY: "frase-larga-pero-no-hex" })).toBe(false);
    expect(calendarSyncEnabled({ TOKEN_ENCRYPTION_KEY: key })).toBe(false);
  });
});
