import AsyncStorage from "@react-native-async-storage/async-storage";

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Las preferencias locales no son necesarias para usar la agenda.
  }
}

export async function readText(key: string) {
  try {
    return (await AsyncStorage.getItem(key)) ?? "";
  } catch {
    return "";
  }
}

export async function writeText(key: string, value: string) {
  try {
    if (value) await AsyncStorage.setItem(key, value);
    else await AsyncStorage.removeItem(key);
  } catch {
    // La zona es opcional.
  }
}
