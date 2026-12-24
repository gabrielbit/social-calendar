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
  venueName?: string | null;
  descriptionHtml?: string | null;
  siteUrl?: string | null;
  ticketsUrl?: string | null;
  coverImageUrl?: string | null;
  priceLabel?: string | null;
  authorId?: string | null;
  authorName?: string | null;
  authorSlug?: string | null;
  allDay?: boolean;
  timezone?: string | null;
  occurrenceId?: string | null;
  linkedSourceUrls?: string[] | null;
};

export type CatalogMatchCandidate = {
  event: CatalogExistingEvent;
  reasons: string[];
  score: number;
};

export type CatalogMatchResult =
  | { kind: "none" }
  | { kind: "one"; event: CatalogExistingEvent; reasons: string[]; candidates: CatalogMatchCandidate[] }
  | { kind: "ambiguous"; events: CatalogExistingEvent[]; candidates: CatalogMatchCandidate[] };

export type CatalogReviewDecision = {
  review: boolean;
  reasons: string[];
};

export type CatalogSyncAction =
  | { kind: "review"; reasons: string[]; candidates: CatalogMatchCandidate[]; existingEventId: string | null }
  | { kind: "link"; event: CatalogExistingEvent }
  | { kind: "update"; event: CatalogExistingEvent }
  | { kind: "unchanged"; event: CatalogExistingEvent }
  | { kind: "create" };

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

export function catalogPlainText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function catalogDescriptionSimilarity(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  return catalogTitleSimilarity(catalogPlainText(a), catalogPlainText(b));
}

const GENERIC_PATH = /^(?:\/|\/agenda|\/eventos|\/events|\/programacion|\/programación|\/shows)?\/?$/i;
const ALIGNED_MINUTES = 45;
const UNSURE_MINUTES = 90;

export function normalizeCatalogUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`.toLowerCase();
  } catch {
    return null;
  }
}

export function isGenericCatalogUrl(value: string | null | undefined, sourceUrl?: string | null): boolean {
  const normalized = normalizeCatalogUrl(value);
  if (!normalized) return true;
  if (sourceUrl && normalizeCatalogUrl(sourceUrl) === normalized) return true;
  try {
    const url = new URL(value!.trim());
    return GENERIC_PATH.test(url.pathname.replace(/\/+$/, "") || "/");
  } catch {
    return true;
  }
}

function catalogMinutesApart(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 60_000;
}

function catalogPlaceRelation(
  candidate: CatalogCandidate,
  event: CatalogExistingEvent,
  venueId: string | null,
): "same" | "unknown" | "different" {
  if (venueId && event.venueId) return event.venueId === venueId ? "same" : "different";
  if (candidate.venueName && event.venueName) {
    return catalogTitleSimilarity(candidate.venueName, event.venueName) >= 0.6 ? "same" : "different";
  }
  if (venueId && !event.venueId) return "unknown";
  return "unknown";
}

function catalogLinkMatch(candidate: CatalogCandidate, event: CatalogExistingEvent): string | null {
  const candidateTickets = normalizeCatalogUrl(candidate.ticketsUrl);
  const eventTickets = normalizeCatalogUrl(event.ticketsUrl);
  if (candidateTickets && eventTickets && candidateTickets === eventTickets) {
    return "Mismo enlace de entradas";
  }

  const eventLinks = [
    event.ticketsUrl,
    event.siteUrl,
    ...(event.linkedSourceUrls ?? []),
  ]
    .map((url) => normalizeCatalogUrl(url))
    .filter((url): url is string => Boolean(url));

  const specificCandidate = [candidate.ticketsUrl, candidate.siteUrl, candidate.sourceUrl].filter(
    (url) => url && !isGenericCatalogUrl(url, candidate.sourceUrl === url ? null : candidate.sourceUrl),
  );
  for (const raw of specificCandidate) {
    const key = normalizeCatalogUrl(raw);
    if (key && eventLinks.includes(key) && !isGenericCatalogUrl(raw, candidate.sourceUrl)) {
      return "Mismo enlace de la fecha";
    }
  }
  return null;
}

type ScoredMatch = CatalogMatchCandidate & {
  unequivocal: boolean;
};

function scoreCatalogMatch(
  candidate: CatalogCandidate,
  event: CatalogExistingEvent,
  venueId: string | null,
): ScoredMatch | null {
  if (!candidate.startsAt) return null;
  const timezone = candidate.timezone || event.timezone || DEFAULT_TIMEZONE;
  const place = catalogPlaceRelation(candidate, event, venueId);
  if (place === "different") return null;

  const minutes = catalogMinutesApart(candidate.startsAt, event.startsAt);
  const sameDay = sameCatalogDay(candidate.startsAt, event.startsAt, timezone);
  const bothAllDay = Boolean(candidate.allDay && event.allDay);
  const midnightCross = !sameDay && minutes <= ALIGNED_MINUTES;
  if (!sameDay && !midnightCross) return null;

  const timeAligned = bothAllDay || minutes <= ALIGNED_MINUTES;
  const timeUnsure = !timeAligned && minutes <= UNSURE_MINUTES;
  if (!timeAligned && !timeUnsure) return null;

  const titleSimilarity = catalogTitleSimilarity(candidate.title, event.title);
  const descriptionSimilarity = catalogDescriptionSimilarity(candidate.descriptionHtml, event.descriptionHtml);
  const linkReason = catalogLinkMatch(candidate, event);
  const hasDescriptions =
    catalogPlainText(candidate.descriptionHtml).length >= 24 && catalogPlainText(event.descriptionHtml).length >= 24;
  const descriptionContradicts = hasDescriptions && descriptionSimilarity < 0.2 && titleSimilarity < 0.9;

  // La semejanza de texto o de descripción no alcanza sola: hace falta título o un enlace de esa fecha.
  const titleSupports = titleSimilarity >= 0.5;
  if (!titleSupports && !linkReason) return null;
  if (descriptionSimilarity >= 0.7 && titleSimilarity < 0.5 && !linkReason) return null;

  const reasons: string[] = [];
  if (sameDay || midnightCross) reasons.push("Misma fecha");
  if (timeAligned) reasons.push(bothAllDay ? "Mismo día completo" : "Horario cercano");
  else reasons.push("Horario distinto");
  if (place === "same") reasons.push("Mismo lugar");
  if (titleSimilarity >= 0.75) reasons.push("Título parecido");
  else if (titleSimilarity >= 0.5) reasons.push("Título parcialmente parecido");
  if (hasDescriptions && descriptionSimilarity >= 0.5) reasons.push("Descripción parecida");
  if (descriptionContradicts) reasons.push("Descripción distinta");
  if (linkReason) reasons.push(linkReason);

  const score =
    titleSimilarity * 0.45 +
    descriptionSimilarity * 0.15 +
    (linkReason ? 0.25 : 0) +
    (timeAligned ? 0.15 : 0) +
    (place === "same" ? 0.1 : 0);

  const identity =
    (titleSimilarity >= 0.75 || (Boolean(linkReason) && titleSimilarity >= 0.4) || (titleSimilarity >= 0.6 && descriptionSimilarity >= 0.5)) &&
    !descriptionContradicts;
  const unequivocal = timeAligned && place !== "unknown" && identity && (titleSimilarity >= 0.6 || Boolean(linkReason));

  if (!unequivocal && titleSimilarity < 0.5 && !linkReason) return null;
  if (!unequivocal && descriptionContradicts && titleSimilarity < 0.75) return null;

  return { event, reasons, score, unequivocal };
}

export function matchCatalogEvent(
  candidate: CatalogCandidate,
  existing: CatalogExistingEvent[],
  venueId: string | null,
): CatalogMatchResult {
  if (!candidate.title || !candidate.startsAt) return { kind: "none" };

  const scored = existing
    .map((event) => scoreCatalogMatch(candidate, event, venueId))
    .filter((row): row is ScoredMatch => Boolean(row))
    .sort((a, b) => b.score - a.score || b.event.startsAt.localeCompare(a.event.startsAt));

  if (scored.length === 0) return { kind: "none" };

  const candidates = scored.map(({ event, reasons, score }) => ({ event, reasons, score }));
  const best = scored[0]!;
  const second = scored[1];
  const uniqueBest = !second || best.score - second.score >= 0.18 || !second.unequivocal;

  if (best.unequivocal && uniqueBest) {
    return { kind: "one", event: best.event, reasons: best.reasons, candidates };
  }

  return {
    kind: "ambiguous",
    events: candidates.map((row) => row.event),
    candidates,
  };
}

export function catalogOwnedAuthor(authorId: string | null | undefined, catalogAuthorIds: Iterable<string>): boolean {
  if (!authorId) return false;
  return new Set(catalogAuthorIds).has(authorId);
}

export function decideCatalogSyncAction(
  candidate: CatalogCandidate,
  match: CatalogMatchResult,
  review: CatalogReviewDecision,
  catalogAuthorIds: Iterable<string>,
): CatalogSyncAction {
  const candidates = match.kind === "none" ? [] : match.candidates;
  if (match.kind === "ambiguous" || review.review) {
    const reasons = [...review.reasons];
    if (match.kind === "ambiguous" && !reasons.includes("ambiguous_match")) reasons.push("ambiguous_match");
    if (match.kind !== "none") {
      for (const reason of match.candidates[0]?.reasons ?? []) {
        if (!reasons.includes(reason)) reasons.push(reason);
      }
    }
    return {
      kind: "review",
      reasons,
      candidates,
      existingEventId: match.kind === "one" && catalogOwnedAuthor(match.event.authorId, catalogAuthorIds) ? match.event.id : null,
    };
  }

  if (match.kind === "one") {
    if (catalogOwnedAuthor(match.event.authorId, catalogAuthorIds)) {
      if (!catalogCandidateChanged(candidate, match.event) && !candidate.cancelled) {
        return { kind: "unchanged", event: match.event };
      }
      return { kind: "update", event: match.event };
    }
    return { kind: "link", event: match.event };
  }

  return { kind: "create" };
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
