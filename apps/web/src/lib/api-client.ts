"use client";

import { apiUrl } from "@/lib/api-url";
import { createClient } from "@/lib/supabase/client";

async function send(method: string, path: string, json?: unknown, signal?: AbortSignal): Promise<Response> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    throw new Error("Tenés que iniciar sesión");
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    body: json === undefined ? undefined : JSON.stringify(json),
    signal,
  });
  if (res.ok) return res;

  const parsed = parseBody(await res.text());
  const message =
    typeof parsed === "object" && parsed && "error" in parsed
      ? String((parsed as { error: string }).error)
      : res.statusText;
  throw Object.assign(new Error(message), { status: res.status, payload: parsed });
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: text };
  }
}

async function clientApiRequest<T>(method: string, path: string, json?: unknown): Promise<T> {
  const res = await send(method, path, json);
  return parseBody(await res.text()) as T;
}

/** Lee una respuesta de una línea JSON por evento a medida que llega. */
export async function clientApiStream<T>(
  path: string,
  json: unknown,
  onEvent: (event: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await send("POST", path, json, signal);
  if (!res.body) throw new Error("La respuesta llegó vacía");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += value;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) if (line) onEvent(JSON.parse(line) as T);
  }
  if (pending.trim()) onEvent(JSON.parse(pending) as T);
}

export async function clientApiPost<T>(path: string, json: unknown): Promise<T> {
  return clientApiRequest<T>("POST", path, json);
}

export async function clientApiGet<T>(path: string): Promise<T> {
  return clientApiRequest<T>("GET", path);
}

export async function clientApiPatch<T>(path: string, json: unknown): Promise<T> {
  return clientApiRequest<T>("PATCH", path, json);
}

export async function clientApiPut<T>(path: string, json: unknown): Promise<T> {
  return clientApiRequest<T>("PUT", path, json);
}

export async function clientApiDelete<T>(path: string): Promise<T> {
  return clientApiRequest<T>("DELETE", path);
}
