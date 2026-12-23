export type LoginContext = { next: string; flow?: string };
export const ACCESS_COOKIE = "agenda-login";
export const ACCESS_SECONDS = 5 * 60;
export const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Las páginas de publicación y de invitación son destinos válidos, pero nunca
// pueden usarse como callbacks ni como instrucciones para modificar datos.
export function loginDestination(raw: string | null): string {
  if (!raw || raw.length > 4096 || /[\x00-\x1f\x7f\\]/.test(raw)) return "/";
  const path = raw.split(/[?#]/, 1)[0] ?? "";
  if (
    !/^\/[a-zA-Z0-9_./~-]*$/.test(path) ||
    path.includes("//") ||
    /\/\.{1,2}(\/|$)/.test(path) ||
    /^\/(auth|onboarding|backend|api|_next)(\/|$)/i.test(path)
  ) return "/";

  const url = new URL(raw, "https://agenda.invalid");
  url.searchParams.delete("done");
  url.searchParams.delete("target");
  url.searchParams.delete("pending");
  const hash = /^#[\w-]+$/.test(url.hash) ? url.hash : "";
  return url.pathname + url.search + hash;
}

export function loginContext(params: Pick<URLSearchParams, "get">): LoginContext {
  const flow = params.get("flow");
  return {
    next: loginDestination(params.get("next")),
    flow: flow && UUID.test(flow) ? flow : undefined,
  };
}

export function accessPath(
  path: "/auth/login" | "/auth/callback" | "/auth/check-email" | "/onboarding",
  context: LoginContext,
  extra: Record<string, string> = {},
) {
  const params = new URLSearchParams(extra);
  if (context.next !== "/") params.set("next", context.next);
  if (context.flow) params.set("flow", context.flow);
  return params.size ? `${path}?${params}` : path;
}

export function completedPath(
  next: string,
  action: "save" | "follow" | "going" | "repost" | "venue",
  target: string,
  pending = false,
) {
  const url = new URL(loginDestination(next), "https://agenda.invalid");
  url.searchParams.set("done", action);
  if (action === "save" || action === "going" || action === "repost") url.searchParams.set("target", target);
  else if (pending) url.searchParams.set("pending", "1");
  return url.pathname + url.search + url.hash;
}
