import type { PendingIntent } from "./types";
import { readJson, writeJson } from "./storage";
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "agenda:pending-login";

export async function saveIntent(intent: PendingIntent) {
  await writeJson(KEY, { ...intent, expires: Date.now() + 60 * 60 * 1000 });
}

export async function readIntent(): Promise<PendingIntent | null> {
  const stored = await readJson<PendingIntent & { expires?: number }>(KEY);
  if (!stored || (stored.expires && stored.expires < Date.now())) {
    await clearIntent();
    return null;
  }
  return stored;
}

export async function clearIntent() {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // Si no se puede borrar, el vencimiento evita repetir la acción más tarde.
  }
}
