import { config } from "./config";
import { getSupabase } from "./supabase";

async function request<T>(method: string, path: string, json?: unknown): Promise<T> {
  const supabase = getSupabase();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Tenés que iniciar sesión");

  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${session.access_token}`,
  };
  if (json !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(`${config.apiUrl}/api${path}`, {
    method,
    headers,
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = { error: text };
    }
  }
  if (!response.ok) {
    const message =
      typeof parsed === "object" && parsed && "error" in parsed
        ? String((parsed as { error: string }).error)
        : "No se pudo completar la acción.";
    throw Object.assign(new Error(message), { status: response.status, payload: parsed });
  }
  return parsed as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, json: unknown) => request<T>("POST", path, json),
  patch: <T>(path: string, json: unknown) => request<T>("PATCH", path, json),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
