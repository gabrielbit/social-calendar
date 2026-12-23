"use client";

import {
  ACCESS_COOKIE,
  ACCESS_SECONDS,
  UUID,
  accessPath,
  loginDestination,
  type LoginContext,
} from "./auth-return";

const PENDING = "agenda:pending-login";
const LIFETIME = 60 * 60 * 1000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export type LoginIntent = "save" | "follow" | "going" | "repost" | "venue" | "return";

type PendingLogin = {
  flow: string;
  next: string;
  scroll: number;
  label?: string;
  expires: number;
} & (
  | { intent: "save" | "follow" | "going" | "repost"; target: string }
  | { intent: "venue"; target: string }
  | { intent: "return" }
);

function pendingKey(flow: string) {
  return `${PENDING}:${flow}`;
}

function readPending(flow: string): PendingLogin | null {
  try {
    const scoped = localStorage.getItem(pendingKey(flow));
    if (scoped) return JSON.parse(scoped) as PendingLogin;
    const legacy = JSON.parse(localStorage.getItem(PENDING) ?? "null") as PendingLogin | null;
    return legacy?.flow === flow ? legacy : null;
  } catch {
    return null;
  }
}

function writePending(pending: PendingLogin) {
  localStorage.setItem(pendingKey(pending.flow), JSON.stringify(pending));
}

function clearPending(flow: string) {
  localStorage.removeItem(pendingKey(flow));
  try {
    const legacy = JSON.parse(localStorage.getItem(PENDING) ?? "null") as PendingLogin | null;
    if (legacy?.flow === flow) localStorage.removeItem(PENDING);
  } catch {
    localStorage.removeItem(PENDING);
  }
}

function validTarget(intent: LoginIntent, target?: string) {
  if (!target) return false;
  if (intent === "venue") return SLUG.test(target) && target.length <= 80;
  return UUID.test(target);
}

// Solo el handler de la acción crea la intención. El enlace lleva una referencia
// opaca: ni el objeto a modificar ni su nombre provienen de la URL.
export function socialLoginUrl(
  intent: LoginIntent,
  target?: string,
  label?: string,
): string {
  const { pathname, search, hash } = window.location;
  const next = loginDestination(pathname + search + hash);
  try {
    const flow = crypto.randomUUID();
    const pending: PendingLogin = {
      flow,
      next,
      scroll: Math.max(0, Math.round(window.scrollY)),
      label: label?.trim().slice(0, 160),
      expires: Date.now() + LIFETIME,
      ...(intent !== "return" && validTarget(intent, target)
        ? { intent, target: target! }
        : { intent: "return" }),
    };
    writePending(pending);
    return accessPath("/auth/login", pending);
  } catch {
    // Si se bloqueó el almacenamiento, volver a la ficha sin simular un guardado.
    return accessPath("/auth/login", { next });
  }
}

export function pendingLogin({ flow, next }: LoginContext): PendingLogin | null {
  if (!flow) return null;
  const pending = readPending(flow);
  if (!pending || pending.flow !== flow || pending.next !== next) return null;
  if (!Number.isFinite(pending.expires) || pending.expires <= Date.now()) {
    clearPending(flow);
    return null;
  }
  if (!Number.isSafeInteger(pending.scroll) || pending.scroll < 0) return null;
  if (pending.label !== undefined && typeof pending.label !== "string") return null;
  if (pending.intent === "return") return pending;
  if (
    (pending.intent === "save" || pending.intent === "follow" || pending.intent === "going" || pending.intent === "repost")
    && UUID.test(pending.target)
  ) {
    return pending;
  }
  if (pending.intent === "venue" && SLUG.test(pending.target)) return pending;
  return null;
}

export function cancelLogin(context: LoginContext) {
  if (context.flow && pendingLogin(context)) clearPending(context.flow);
}

// Mismo comprobante efímero que deja el callback de PKCE. No contiene tokens.
export function finishPasswordLogin(context: LoginContext, userId: string) {
  if (context.flow) {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ACCESS_COOKIE}=${userId}.${context.flow}; Path=/onboarding; Max-Age=${ACCESS_SECONDS}; SameSite=Lax${secure}`;
  }
  window.location.replace(accessPath("/onboarding", context));
}

export async function consumeLogin(context: LoginContext, userId: string) {
  function take() {
    const pending = pendingLogin(context);
    const receipt = `${ACCESS_COOKIE}=${userId}.${context.flow}`;
    if (!pending || !document.cookie.split(/;\s*/).includes(receipt)) return null;
    if (context.flow) clearPending(context.flow);
    document.cookie = `${ACCESS_COOKIE}=; Path=/onboarding; Max-Age=0; SameSite=Lax`;
    return pending;
  }
  // Dos pestañas abiertas con el mismo enlace no deben enviar la acción dos veces.
  return navigator.locks ? navigator.locks.request(`${PENDING}:${context.flow ?? "none"}`, take) : take();
}

// El router mantiene el documento. Esperar a que el contenido de destino
// reemplace al formulario antes de restaurar el desplazamiento.
export function returnToPage(
  router: { replace: (url: string, options: { scroll: boolean }) => void },
  destination: string,
  scroll = 0,
) {
  // La navegación suave a /e/... abre un modal sobre la pantalla de acceso.
  if (destination.startsWith("/e/")) {
    window.location.replace(destination);
    return;
  }
  if (!scroll) {
    router.replace(destination, { scroll: true });
    return;
  }
  const target = new URL(destination, window.location.origin).pathname;
  router.replace(destination, { scroll: false });
  const deadline = performance.now() + 8000;
  let arrivedAt = 0;
  function restore() {
    if (window.location.pathname === target) {
      if (!arrivedAt) arrivedAt = performance.now();
      if (document.documentElement.scrollHeight >= scroll + window.innerHeight || performance.now() - arrivedAt > 700) {
        window.scrollTo({ top: scroll, behavior: "instant" });
        return;
      }
    }
    if (performance.now() < deadline) requestAnimationFrame(restore);
  }
  requestAnimationFrame(restore);
}

export function cancelDestination(next: string) {
  if (/^\/(settings|agentes|grupos)(\/|$)/.test(next) || /\/edit$/.test(next)) return "/";
  return next;
}
