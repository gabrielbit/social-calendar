import { describe, expect, it } from "vitest";
import {
  DEFAULT_CATALOG_REVIEW_CRITERIA,
  catalogCandidateChanged,
  decideCatalogSyncAction,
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
    authorId: "publisher",
    ...partial,
  };
}

describe("catálogo", () => {
  it("encuentra el mismo evento por título, fecha, horario y lugar", () => {
    const match = matchCatalogEvent(candidate(), [existing()], venueId);
    expect(match.kind).toBe("one");
    if (match.kind === "one") {
      expect(match.reasons).toEqual(expect.arrayContaining(["Misma fecha", "Horario cercano", "Mismo lugar", "Título parecido"]));
    }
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

  it("no trata como duplicado otra fecha de la misma serie", () => {
    const match = matchCatalogEvent(
      candidate({ startsAt: "2026-12-27T02:59:00.000Z" }),
      [existing({ startsAt: "2026-12-20T02:59:00.000Z", endsAt: "2026-12-20T06:00:00.000Z" })],
      venueId,
    );
    expect(match.kind).toBe("none");
  });

  it("distingue funciones sucesivas el mismo día", () => {
    const match = matchCatalogEvent(
      candidate({ startsAt: "2026-12-27T02:00:00.000Z", endsAt: "2026-12-27T04:00:00.000Z" }),
      [existing({ startsAt: "2026-12-27T05:30:00.000Z", endsAt: "2026-12-27T07:30:00.000Z" })],
      venueId,
    );
    expect(match.kind).toBe("none");
  });

  it("deja convivir eventos simultáneos con títulos distintos", () => {
    const match = matchCatalogEvent(
      candidate({ title: "Club 69" }),
      [existing({ title: "Taller de tango", descriptionHtml: "<p>Clase abierta con orquesta en vivo.</p>" })],
      venueId,
    );
    expect(match.kind).toBe("none");
  });

  it("no identifica un duplicado solo por descripción parecida", () => {
    const description = "<p>Noche de club con DJ invitado, pista abierta y barra hasta tarde en Niceto.</p>";
    const match = matchCatalogEvent(
      candidate({ title: "Club 69", descriptionHtml: description }),
      [existing({ title: "Fiesta under", descriptionHtml: description })],
      venueId,
    );
    expect(match.kind).toBe("none");
  });

  it("usa el enlace de entradas de esa fecha como evidencia", () => {
    const match = matchCatalogEvent(
      candidate({ title: "Club 69 Niceto", ticketsUrl: "https://tickets.example/club-69" }),
      [existing({ title: "Club 69", ticketsUrl: "https://tickets.example/club-69" })],
      venueId,
    );
    expect(match.kind).toBe("one");
  });

  it("vincula un original ajeno y actualiza solo el catálogo propio", () => {
    const foreign = matchCatalogEvent(candidate(), [existing({ authorId: "ana" })], venueId);
    const owned = matchCatalogEvent(
      candidate(),
      [existing({
        authorId: "publisher",
        siteUrl: "https://nicetoclub.com/agenda",
        ticketsUrl: "https://tickets.example/club-69",
        coverImageUrl: "https://nicetoclub.com/flyer.jpg",
      })],
      venueId,
    );
    const review = evaluateCatalogReview(candidate(), foreign, DEFAULT_CATALOG_REVIEW_CRITERIA, {
      now: new Date("2026-12-20T00:00:00.000Z"),
    });
    expect(decideCatalogSyncAction(candidate(), foreign, review, ["publisher"])).toEqual({
      kind: "link",
      event: expect.objectContaining({ authorId: "ana" }),
    });
    expect(
      decideCatalogSyncAction(
        candidate({ siteUrl: "https://nicetoclub.com/agenda" }),
        owned,
        review,
        ["publisher"],
      ).kind,
    ).toBe("unchanged");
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
