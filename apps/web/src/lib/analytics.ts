export const GTM_ID = "GTM-KRQC93CC";

export const ORIGENES = [
  "inicio",
  "muro",
  "calendario",
  "ficha",
  "perfil",
  "lugar",
  "explorar",
  "nav",
  "cuenta",
  "acceso",
  "publicar",
  "grupo",
  "invitacion",
  "ajustes",
  "onboarding",
  "agentes",
] as const;

export type AnalyticsOrigin = (typeof ORIGENES)[number];

export type AnalyticsParams = Record<string, string | number | boolean | null | undefined>;

const NAME_RE = /^[a-z]+-[a-zA-Z][a-zA-Z0-9]*-[a-zA-Z][a-zA-Z0-9]*$/;
const BLOCKED_KEYS = new Set([
  "email",
  "correo",
  "nombre",
  "titulo",
  "nota",
  "query",
  "q",
  "password",
  "token",
  "slug",
]);

const CAPAS: Record<string, string> = {
  mine: "miAgenda",
  following: "siguiendo",
  venues: "lugares",
  suggested: "sugeridos",
  going: "voy",
  personal: "personal",
  fechas: "fechasRed",
};

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function nombreEvento(origen: string, accion: string, objeto: string) {
  return `${origen}-${accion}-${objeto}`;
}

export function nombreGa4(nombre: string) {
  return nombre.replaceAll("-", "_");
}

export function esNombreEvento(nombre: string) {
  return NAME_RE.test(nombre) && nombre.length <= 40;
}

export function capaAnalytics(id: string) {
  return CAPAS[id] ?? "grupo";
}

export function origenDeLista(context?: "wall" | "calendar" | "profile"): AnalyticsOrigin {
  if (context === "calendar") return "calendario";
  if (context === "profile") return "perfil";
  if (context === "wall") return "muro";
  return "explorar";
}

export function origenDesdeUbicacion(
  pathname: string,
  search = "",
  loggedIn = false,
): AnalyticsOrigin {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (pathname === "/") {
    if (!loggedIn && params.get("muro") !== "1" && !params.has("fecha")) return "inicio";
    return "muro";
  }
  if (pathname.startsWith("/mi-agenda")) return "calendario";
  if (pathname.startsWith("/e/") || /\/e\/[^/]+/.test(pathname)) return "ficha";
  if (pathname.startsWith("/a/")) return "perfil";
  if (pathname.startsWith("/l/")) return "lugar";
  if (pathname.startsWith("/explorar")) return "explorar";
  if (pathname.startsWith("/events/")) return "publicar";
  if (pathname.startsWith("/auth/")) return "acceso";
  if (pathname.startsWith("/settings")) return "ajustes";
  if (pathname.startsWith("/grupos/")) return "grupo";
  if (pathname.startsWith("/invitacion/")) return "invitacion";
  if (pathname.startsWith("/onboarding")) return "onboarding";
  if (pathname.startsWith("/agentes") || pathname.startsWith("/mcp/")) return "agentes";
  return "nav";
}

function valorSeguro(value: string | number | boolean) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim().slice(0, 40);
  if (!trimmed || trimmed.includes("@") || /https?:\/\//i.test(trimmed)) return undefined;
  return trimmed;
}

export function limpiarParams(params: AnalyticsParams = {}) {
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (BLOCKED_KEYS.has(key)) continue;
    const safe = valorSeguro(value);
    if (safe === undefined) continue;
    clean[key] = safe;
  }
  return clean;
}

function browserWindow() {
  return (globalThis as { window?: Window }).window;
}

export function track(
  origen: AnalyticsOrigin,
  accion: string,
  objeto: string,
  params: AnalyticsParams = {},
) {
  const current = browserWindow();
  if (!current) return;
  const nombre = nombreEvento(origen, accion, objeto);
  if (!esNombreEvento(nombre)) return;
  current.dataLayer = current.dataLayer || [];
  current.dataLayer.push({
    event: nombre,
    nombre_evento: nombre,
    nombre_ga4: nombreGa4(nombre),
    origen,
    accion,
    objeto,
    ...limpiarParams(params),
  });
}

export function trackPagina(origen: AnalyticsOrigin, extra: AnalyticsParams = {}) {
  track(origen, "ver", "pagina", extra);
}
