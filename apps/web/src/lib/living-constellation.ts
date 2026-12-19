import { formatEventClock, formatEventDate } from "@/lib/dates";
import type { SocialDate } from "@/lib/social";
import type { Tag } from "@/lib/types";

export type LivingKind = "event" | "promoter" | "tag" | "place";

export type LivingPersistence = "fixed" | "fleeting";

export type LivingNode = {
  id: string;
  kind: LivingKind;
  label: string;
  href: string;
  detail: string;
  weight: number;
  hue: number;
  persistence: LivingPersistence;
};

export type LivingEdge = {
  a: string;
  b: string;
};

export type LivingGraph = {
  nodes: LivingNode[];
  edges: LivingEdge[];
};

function planKey(event: SocialDate) {
  return `${event.title}::${event.author_slug}`;
}

function uniquePlans(events: SocialDate[], limit: number) {
  const seen = new Set<string>();
  const plans: SocialDate[] = [];
  for (const event of events) {
    const key = planKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    plans.push(event);
    if (plans.length >= limit) break;
  }
  return plans;
}

function hoursUntil(iso: string) {
  return (Date.parse(iso) - Date.now()) / 36e5;
}

function eventHue(iso: string) {
  const hours = hoursUntil(iso);
  if (hours <= 12) return 28;
  if (hours <= 48) return 330;
  if (hours <= 168) return 286;
  return 258;
}

function placeName(event: SocialDate) {
  return event.venue_name || event.zone || event.city || "";
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildLivingGraph(events: SocialDate[], tags: Tag[]): LivingGraph {
  const repeats = new Map<string, number>();
  for (const event of events) repeats.set(planKey(event), (repeats.get(planKey(event)) ?? 0) + 1);

  const plans = uniquePlans(events, 40);
  const nodes: LivingNode[] = [];
  const edges: LivingEdge[] = [];
  const seen = new Set<string>();

  const addNode = (node: LivingNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    nodes.push(node);
  };

  let fixedPlans = 0;
  for (const event of plans) {
    const place = placeName(event);
    const recurring = (repeats.get(planKey(event)) ?? 1) > 1;
    // Al menos un tercio de los planes tiene que poder aparecer y desaparecer.
    const persistence = recurring && fixedPlans < Math.max(6, Math.floor(plans.length * 0.6)) ? "fixed" : "fleeting";
    if (persistence === "fixed") fixedPlans += 1;
    addNode({
      id: `event:${event.occurrence_id}`,
      kind: "event",
      label: event.title,
      href: `/e/${event.occurrence_id}`,
      detail: [
        formatEventDate(event.starts_at, event.timezone, event.all_day),
        formatEventClock(event.starts_at, event.timezone, event.all_day),
        place,
        event.author_name,
      ]
        .filter(Boolean)
        .join(" · "),
      weight: hoursUntil(event.starts_at) <= 48 ? 1.25 : 1,
      hue: eventHue(event.starts_at),
      persistence,
    });
  }

  const promoters = new Map<string, { slug: string; name: string; count: number }>();
  for (const event of plans) {
    const current = promoters.get(event.author_slug);
    if (current) current.count += 1;
    else promoters.set(event.author_slug, { slug: event.author_slug, name: event.author_name, count: 1 });
  }

  for (const promoter of [...promoters.values()].slice(0, 10)) {
    addNode({
      id: `promoter:${promoter.slug}`,
      kind: "promoter",
      label: promoter.name,
      href: `/a/${promoter.slug}`,
      detail: promoter.count === 1 ? "1 plan publicado" : `${promoter.count} planes publicados`,
      weight: 0.92,
      hue: 258,
      persistence: "fixed",
    });
  }

  const places = new Map<string, { name: string; count: number }>();
  for (const event of plans) {
    const name = placeName(event);
    if (!name) continue;
    const current = places.get(name);
    if (current) current.count += 1;
    else places.set(name, { name, count: 1 });
  }

  for (const place of [...places.values()].slice(0, 10)) {
    addNode({
      id: `place:${slugify(place.name)}`,
      kind: "place",
      label: place.name,
      href: `/explorar?q=${encodeURIComponent(place.name)}`,
      detail: place.count === 1 ? "1 plan en este lugar" : `${place.count} planes en este lugar`,
      weight: 0.78,
      hue: 34,
      persistence: "fixed",
    });
  }

  for (const tag of tags.slice(0, 12)) {
    addNode({
      id: `tag:${tag.slug}`,
      kind: "tag",
      label: tag.name,
      href: `/explorar?tag=${tag.slug}`,
      detail: "Tema de la agenda",
      weight: 0.7,
      hue: 168,
      persistence: "fixed",
    });
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  const connect = (a: string, b: string) => {
    if (!nodeIds.has(a) || !nodeIds.has(b) || a === b) return;
    edges.push({ a, b });
  };

  for (const event of plans) {
    const eventId = `event:${event.occurrence_id}`;
    connect(eventId, `promoter:${event.author_slug}`);
    const place = placeName(event);
    if (place) connect(eventId, `place:${slugify(place)}`);

    const haystack = `${event.title} ${event.author_name} ${place}`.toLocaleLowerCase("es");
    const matched = tags.filter((tag) => haystack.includes(tag.name.toLocaleLowerCase("es")) || haystack.includes(tag.slug.replace(/-/g, " ")));
    const fallback = tags[Math.abs(hash(event.occurrence_id)) % Math.max(tags.length, 1)];
    for (const tag of (matched.length > 0 ? matched : fallback ? [fallback] : []).slice(0, 2)) {
      connect(eventId, `tag:${tag.slug}`);
    }
  }

  return { nodes, edges };
}

function hash(value: string) {
  let result = 0;
  for (let i = 0; i < value.length; i += 1) {
    result = (result * 31 + value.charCodeAt(i)) | 0;
  }
  return result;
}
