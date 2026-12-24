import { DEFAULT_TIMEZONE } from "./schemas.js";

export const CATALOG_SOURCE_KINDS = ["website", "agenda", "instagram", "tickets", "ics"] as const;
export type CatalogSourceKind = (typeof CATALOG_SOURCE_KINDS)[number];

export type CatalogReviewCriterion = {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
};

export const DEFAULT_CATALOG_REVIEW_CRITERIA: CatalogReviewCriterion[] = [
  {
    key: "missing_title",
    label: "Falta el título",
    description: "Sin un título claro no se publica ni se modifica el evento.",
    enabled: true,
  },
  {
    key: "missing_starts_at",
    label: "Falta la fecha de inicio",
    description: "Sin fecha u hora de inicio verificable el hallazgo queda en revisión.",
    enabled: true,
  },
  {
    key: "missing_source",
    label: "Falta la fuente",
    description: "Cada alta o cambio tiene que apuntar a la URL de donde salió el dato.",
    enabled: true,
  },
  {
    key: "ambiguous_match",
    label: "Coincidencia ambigua",
    description: "Hay más de un evento existente que podría ser el mismo plan.",
    enabled: true,
  },
  {
    key: "low_confidence",
    label: "Extracción poco clara",
    description: "El agente no pudo leer el dato con suficiente certeza.",
    enabled: true,
  },
  {
    key: "past_event",
    label: "El evento ya terminó",
    description: "No se publican altas de planes cuya fecha ya pasó.",
    enabled: true,
  },
  {
    key: "duplicate_candidate",
    label: "Hallazgo duplicado",
    description: "La misma corrida encontró dos veces el mismo plan.",
    enabled: true,
  },
  {
    key: "missing_cover",
    label: "Falta el flyer",
    description: "Si está activo, un evento sin gráfica oficial pasa a revisión.",
    enabled: false,
  },
  {
    key: "missing_tickets",
    label: "Falta el link de entradas",
    description: "Si está activo, un evento sin enlace de entradas pasa a revisión.",
    enabled: false,
  },
];

export type CatalogCandidate = {
  title: string | null;
  descriptionHtml?: string | null;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  timezone: string;
  venueName?: string | null;
  siteUrl?: string | null;
  ticketsUrl?: string | null;
  priceLabel?: string | null;
  isFree?: boolean;
  coverImageUrl?: string | null;
  sourceUrl: string | null;
  confidence: number;
  cancelled?: boolean;
};

export type CatalogExistingEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  venueId: string | null;
  siteUrl?: string | null;
  ticketsUrl?: string | null;
  coverImageUrl?: string | null;
  priceLabel?: string | null;
};

export type CatalogMatchResult =
  | { kind: "none" }
  | { kind: "one"; event: CatalogExistingEvent }
  | { kind: "ambiguous"; events: CatalogExistingEvent[] };

export type CatalogReviewDecision = {
  review: boolean;
  reasons: string[];
};

const TITLE_STOPWORDS = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "the", "a"]);

export function normalizeCatalogTitle(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function catalogTitleTokens(value: string | null | undefined): string[] {
  return normalizeCatalogTitle(value)
    .split(" ")
    .filter((token) => token.length > 1 && !TITLE_STOPWORDS.has(token));
}

export function catalogTitleSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const left = catalogTitleTokens(a);
  const right = catalogTitleTokens(b);
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  const overlap = left.filter((token) => rightSet.has(token)).length;
  return overlap / Math.max(left.length, right.length);
}

export function sameCatalogDay(a: string, b: string, timezone = DEFAULT_TIMEZONE): boolean {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return format.format(new Date(a)) === format.format(new Date(b));
}

export function matchCatalogEvent(
  candidate: CatalogCandidate,
  existing: CatalogExistingEvent[],
  venueId: string | null,
): CatalogMatchResult {
  if (!candidate.title || !candidate.startsAt) return { kind: "none" };

  const scored = existing
    .filter((event) => (venueId ? event.venueId === venueId : true))
    .map((event) => {
      const sameDay = sameCatalogDay(candidate.startsAt!, event.startsAt, candidate.timezone);
      const hoursApart =
        Math.abs(Date.parse(candidate.startsAt!) - Date.parse(event.startsAt)) / 3_600_000;
      const similarity = catalogTitleSimilarity(candidate.title, event.title);
      const closeInTime = sameDay || hoursApart <= 3;
      return { event, similarity, closeInTime };
    })
    .filter((row) => row.closeInTime && row.similarity >= 0.6)
    .sort((a, b) => b.similarity - a.similarity);

  if (scored.length === 0) return { kind: "none" };
  if (scored.length === 1 || scored[0]!.similarity - scored[1]!.similarity >= 0.25) {
    return { kind: "one", event: scored[0]!.event };
  }
  return { kind: "ambiguous", events: scored.map((row) => row.event) };
}

export function catalogCandidateChanged(
  candidate: CatalogCandidate,
  existing: CatalogExistingEvent,
): boolean {
  if (candidate.title && normalizeCatalogTitle(candidate.title) !== normalizeCatalogTitle(existing.title)) {
    return true;
  }
  if (candidate.startsAt && Date.parse(candidate.startsAt) !== Date.parse(existing.startsAt)) return true;
  if (candidate.endsAt && Date.parse(candidate.endsAt) !== Date.parse(existing.endsAt)) return true;
  if (candidate.siteUrl && candidate.siteUrl !== existing.siteUrl) return true;
  if (candidate.ticketsUrl && candidate.ticketsUrl !== existing.ticketsUrl) return true;
  if (candidate.coverImageUrl && candidate.coverImageUrl !== existing.coverImageUrl) return true;
  if (candidate.priceLabel && candidate.priceLabel !== existing.priceLabel) return true;
  return Boolean(candidate.cancelled);
}

export function evaluateCatalogReview(
  candidate: CatalogCandidate,
  match: CatalogMatchResult,
  criteria: CatalogReviewCriterion[],
  opts: { minConfidence?: number; duplicate?: boolean; now?: Date } = {},
): CatalogReviewDecision {
  const enabled = new Set(criteria.filter((item) => item.enabled).map((item) => item.key));
  const reasons: string[] = [];
  const now = opts.now ?? new Date();
  const minConfidence = opts.minConfidence ?? 0.7;

  if (enabled.has("missing_title") && !candidate.title?.trim()) reasons.push("missing_title");
  if (enabled.has("missing_starts_at") && !candidate.startsAt) reasons.push("missing_starts_at");
  if (enabled.has("missing_source") && !candidate.sourceUrl) reasons.push("missing_source");
  if (enabled.has("ambiguous_match") && match.kind === "ambiguous") reasons.push("ambiguous_match");
  if (enabled.has("low_confidence") && candidate.confidence < minConfidence) reasons.push("low_confidence");
  if (enabled.has("duplicate_candidate") && opts.duplicate) reasons.push("duplicate_candidate");
  if (enabled.has("missing_cover") && !candidate.coverImageUrl) reasons.push("missing_cover");
  if (enabled.has("missing_tickets") && !candidate.ticketsUrl) reasons.push("missing_tickets");
  if (
    enabled.has("past_event") &&
    candidate.startsAt &&
    Date.parse(candidate.endsAt ?? candidate.startsAt) < now.getTime() &&
    match.kind === "none"
  ) {
    reasons.push("past_event");
  }

  return { review: reasons.length > 0, reasons };
}

export function catalogCandidateKey(candidate: CatalogCandidate): string {
  return [
    normalizeCatalogTitle(candidate.title),
    candidate.startsAt ? candidate.startsAt.slice(0, 16) : "",
    candidate.sourceUrl ?? "",
  ].join("|");
}

type JsonLdNode = Record<string, unknown>;

export function extractJsonLdEvents(html: string, sourceUrl: string): CatalogCandidate[] {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const events: CatalogCandidate[] = [];

  for (const block of blocks) {
    const raw = block[1]?.trim();
    if (!raw) continue;
    try {
      collectJsonLdEvents(JSON.parse(raw) as unknown, sourceUrl, events);
    } catch {
      // Un bloque JSON-LD inválido no corta el resto de la página.
    }
  }

  return events;
}

function collectJsonLdEvents(node: unknown, sourceUrl: string, out: CatalogCandidate[]) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdEvents(item, sourceUrl, out);
    return;
  }
  if (typeof node !== "object") return;
  const record = node as JsonLdNode;
  if (record["@graph"]) collectJsonLdEvents(record["@graph"], sourceUrl, out);

  const types = jsonLdTypes(record["@type"]);
  if (types.some((type) => type.endsWith("Event"))) {
    const candidate = jsonLdEventToCandidate(record, sourceUrl);
    if (candidate) out.push(candidate);
  }
}

function jsonLdTypes(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
}

function jsonLdEventToCandidate(record: JsonLdNode, sourceUrl: string): CatalogCandidate | null {
  const title = stringValue(record.name);
  const startsAt = isoDate(record.startDate);
  if (!title && !startsAt) return null;

  const endsAt = isoDate(record.endDate) ?? (startsAt ? plusHours(startsAt, 2) : null);
  const image = imageValue(record.image);
  const offers = offerValue(record.offers);
  const location = locationValue(record.location);
  const status = stringValue(record.eventStatus) ?? "";

  return {
    title,
    descriptionHtml: stringValue(record.description)
      ? `<p>${escapeHtml(stringValue(record.description)!)}</p>`
      : null,
    startsAt,
    endsAt,
    allDay: Boolean(startsAt && /^\d{4}-\d{2}-\d{2}$/.test(String(record.startDate))),
    timezone: DEFAULT_TIMEZONE,
    venueName: location,
    siteUrl: stringValue(record.url) ?? sourceUrl,
    ticketsUrl: offers.url,
    priceLabel: offers.priceLabel,
    isFree: offers.isFree,
    coverImageUrl: image,
    sourceUrl,
    confidence: title && startsAt ? 0.92 : 0.55,
    cancelled: /cancel/i.test(status),
  };
}

export function extractOpenGraphImage(html: string): string | null {
  const match =
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html) ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html);
  return match?.[1] ?? null;
}

export function extractPageTitle(html: string): string | null {
  const og =
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html) ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(html);
  if (og?.[1]) return decodeHtml(og[1]).trim();
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  return title ? decodeHtml(title).replace(/\s+/g, " ").trim() : null;
}

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && "name" in value) {
    return stringValue((value as { name?: unknown }).name);
  }
  return null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function plusHours(iso: string, hours: number): string {
  return new Date(Date.parse(iso) + hours * 3_600_000).toISOString();
}

function imageValue(value: unknown): string | null {
  if (typeof value === "string" && /^https?:\/\//i.test(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = imageValue(item);
      if (found) return found;
    }
  }
  if (value && typeof value === "object" && "url" in value) {
    return imageValue((value as { url?: unknown }).url);
  }
  return null;
}

function offerValue(value: unknown): { url: string | null; priceLabel: string | null; isFree: boolean } {
  const offer = Array.isArray(value) ? value[0] : value;
  if (!offer || typeof offer !== "object") return { url: null, priceLabel: null, isFree: false };
  const record = offer as JsonLdNode;
  const url = stringValue(record.url);
  const price = record.price ?? record.lowPrice;
  const currency = stringValue(record.priceCurrency);
  const numeric = typeof price === "number" ? price : typeof price === "string" ? Number(price) : NaN;
  const isFree = numeric === 0;
  const priceLabel = Number.isFinite(numeric)
    ? isFree
      ? "Gratis"
      : `${currency ?? "$"} ${numeric}`
    : stringValue(price);
  return { url, priceLabel, isFree };
}

function locationValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return locationValue(value[0]);
  if (value && typeof value === "object") {
    const record = value as JsonLdNode;
    return stringValue(record.name) ?? stringValue(record.address);
  }
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
