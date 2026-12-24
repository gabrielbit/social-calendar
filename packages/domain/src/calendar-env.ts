const HEX_KEY = /^[a-f0-9]{64}$/i;

type CalendarEnv = {
  CALENDAR_SYNC_ENABLED?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  GOOGLE_TOKEN_ENCRYPTION_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
};

/** AES-256-GCM usa 32 bytes en hex. Acepta el nombre nuevo y el que documenta el deploy. */
export function calendarEncryptionKey(env: CalendarEnv): string | undefined {
  for (const value of [env.TOKEN_ENCRYPTION_KEY, env.GOOGLE_TOKEN_ENCRYPTION_KEY]) {
    if (value && HEX_KEY.test(value)) return value;
  }
  return undefined;
}

function calendarProviderConfigured(env: CalendarEnv): boolean {
  return Boolean(
    (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) ||
    (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET),
  );
}

/**
 * `false` apaga el calendario. `true` lo pide explícitamente.
 * Si la variable no está, alcanza con credenciales de un proveedor y una clave válida.
 */
export function calendarSyncEnabled(env: CalendarEnv): boolean {
  if (env.CALENDAR_SYNC_ENABLED === "false") return false;
  if (env.CALENDAR_SYNC_ENABLED === "true") return true;
  return Boolean(calendarEncryptionKey(env) && calendarProviderConfigured(env));
}
