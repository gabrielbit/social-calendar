import { describe, expect, it } from "vitest";
import {
  DEFAULT_CATALOG_REVIEW_CRITERIA,
  catalogCandidateChanged,
  evaluateCatalogReview,
  extractJsonLdEvents,
  matchCatalogEvent,
  type CatalogCandidate,
  type CatalogExistingEvent,
} from "../catalog.js";

const venueId = "b0100000-0000-4000-8000-000000000001";

function candidate(partial: Partial<CatalogCandidate> = {}): CatalogCandidate {
  return {
    title: "Club 69",
    startsAt: "2026-12-27T02:59:00.000Z",
    endsAt: "2026-12-27T06:00:00.000Z",
    allDay: false,
    timezone: "America/Argentina/Buenos_Aires",
    sourceUrl: "https://nicetoclub.com/agenda",
    confidence: 0.92,
    coverImageUrl: "https://nicetoclub.com/flyer.jpg",
    ticketsUrl: "https://tickets.example/club-69",
    ...partial,
  };
}

function existing(partial: Partial<CatalogExistingEvent> = {}): CatalogExistingEvent {
  return {
    id: "e0100000-0000-4000-8000-000000000001",
    title: "Club 69",
    startsAt: "2026-12-27T02:59:00.000Z",
    endsAt: "2026-12-27T06:00:00.000Z",
    venueId,
    ...partial,
  };
}

describe("catálogo", () => {
  it("encuentra el mismo evento por título y día", () => {
    const match = matchCatalogEvent(candidate(), [existing()], venueId);
    expect(match.kind).toBe("one");
  });

  it("marca coincidencia ambigua si dos eventos del día se parecen", () => {
    const match = matchCatalogEvent(
      candidate({ title: "Club 69" }),
      [
        existing({ id: "e1", title: "Club 69 fiesta" }),
        existing({ id: "e2", title: "Club 69 noche" }),
      ],
      venueId,
    );
    expect(match.kind).toBe("ambiguous");
  });

  it("detecta un cambio de horario para actualizar", () => {
    const current = existing({
      siteUrl: "https://nicetoclub.com/agenda",
      ticketsUrl: "https://tickets.example/club-69",
      coverImageUrl: "https://nicetoclub.com/flyer.jpg",
    });
    expect(
      catalogCandidateChanged(
        candidate({ startsAt: "2026-12-27T03:30:00.000Z" }),
        current,
      ),
    ).toBe(true);
    expect(catalogCandidateChanged(candidate({ siteUrl: current.siteUrl }), current)).toBe(false);
  });

  it("manda a revisión solo los criterios activos", () => {
    const incomplete = candidate({ title: null, confidence: 0.4, coverImageUrl: null });
    const decision = evaluateCatalogReview(incomplete, { kind: "none" }, DEFAULT_CATALOG_REVIEW_CRITERIA);
    expect(decision.review).toBe(true);
    expect(decision.reasons).toContain("missing_title");
    expect(decision.reasons).toContain("low_confidence");
    expect(decision.reasons).not.toContain("missing_cover");
  });

  it("publica un hallazgo completo aunque falte el flyer si ese criterio está apagado", () => {
    const decision = evaluateCatalogReview(
      candidate({ coverImageUrl: null }),
      { kind: "none" },
      DEFAULT_CATALOG_REVIEW_CRITERIA,
      { now: new Date("2026-12-20T00:00:00.000Z") },
    );
    expect(decision).toEqual({ review: false, reasons: [] });
  });

  it("lee eventos JSON-LD de una agenda", () => {
    const html = `
      <script type="application/ld+json">
        {"@type":"Event","name":"Marta Te Amo","startDate":"2026-12-23T20:00:00-03:00","endDate":"2026-12-23T22:00:00-03:00","image":"https://bebopclub.com.ar/flyer.jpg","location":{"@type":"Place","name":"Bebop Club"},"offers":{"url":"https://tickets.example/marta","price":0}}
      </script>
    `;
    const events = extractJsonLdEvents(html, "https://bebopclub.com.ar/agenda");
    expect(events).toHaveLength(1);
    expect(events[0]?.title).toBe("Marta Te Amo");
    expect(events[0]?.venueName).toBe("Bebop Club");
    expect(events[0]?.isFree).toBe(true);
    expect(events[0]?.confidence).toBeGreaterThan(0.9);
  });
});
