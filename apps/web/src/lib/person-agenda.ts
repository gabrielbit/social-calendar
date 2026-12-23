export type AgendaVista = "lista" | "semana" | "mes";

export type AgendaPerson = {
  id: string;
  slug: string;
  name: string;
};

const DAY = /^\d{4}-\d\d-\d\d$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export function parseAgendaVista(value?: string | null): AgendaVista {
  if (value === "semana" || value === "mes") return value;
  return "lista";
}

export function parseAgendaDay(value?: string | null): string | undefined {
  return value && DAY.test(value) ? value : undefined;
}

export function parsePersonSlug(value?: string | null): string | undefined {
  const slug = value?.trim() ?? "";
  return slug && SLUG.test(slug) && slug.length <= 80 ? slug : undefined;
}

export function personAgendaHref(
  slug: string,
  opts: { vista?: AgendaVista | null; fecha?: string | null } = {},
): string {
  const query = new URLSearchParams();
  if (opts.vista && opts.vista !== "lista") query.set("vista", opts.vista);
  const day = parseAgendaDay(opts.fecha);
  if (day) query.set("fecha", day);
  const search = query.toString();
  return `/a/${slug}${search ? `?${search}` : ""}`;
}

export function planBelongsToPerson(
  event: { author_id: string; reposts: { id: string }[] },
  profileId: string,
): boolean {
  return event.author_id === profileId || event.reposts.some((post) => post.id === profileId);
}

export function agendaAttribution(
  event: { author_id: string; author_name: string; author_slug: string; reposts: { id: string; name: string; slug: string }[] },
  follows: readonly string[] = [],
): { id: string; name: string; slug: string } | null {
  const followed = event.reposts.find((post) => follows.includes(post.id));
  const first = followed ?? event.reposts[0];
  if (first) return { id: first.id, name: first.name, slug: first.slug };
  return { id: event.author_id, name: event.author_name, slug: event.author_slug };
}
