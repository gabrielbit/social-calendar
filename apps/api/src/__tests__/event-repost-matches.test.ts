import { describe, expect, it } from "vitest";
import { matchCatalogEvent, type CatalogCandidate, type CatalogExistingEvent } from "@agenda/domain";

const venueId = "b0000000-0000-4000-8000-000000000001";

function candidate(partial: Partial<CatalogCandidate> = {}): CatalogCandidate {
  return {
    title: "Hatha Yoga al amanecer",
    startsAt: "2026-12-25T10:00:00.000Z",
    endsAt: "2026-12-25T11:15:00.000Z",
    allDay: false,
    timezone: "America/Argentina/Buenos_Aires",
    venueName: "Estudio Luz",
    sourceUrl: null,
    confidence: 1,
    ...partial,
  };
}

function existing(partial: Partial<CatalogExistingEvent> = {}): CatalogExistingEvent {
  return {
    id: "e0000000-0000-4000-8000-000000000001",
    title: "Hatha Yoga al amanecer",
    startsAt: "2026-12-25T10:00:00.000Z",
    endsAt: "2026-12-25T11:15:00.000Z",
    venueId,
    venueName: "Estudio Luz",
    authorId: "ana",
    authorName: "Ana Ruiz",
    occurrenceId: "o0000000-0000-4000-8000-000000000001",
    ...partial,
  };
}

describe("coincidencias para difusión manual", () => {
  it("encuentra el original vigente por título, horario y lugar", () => {
    const match = matchCatalogEvent(candidate(), [existing()], venueId);
    expect(match.kind).toBe("one");
    if (match.kind === "one") {
      expect(match.event.occurrenceId).toBe("o0000000-0000-4000-8000-000000000001");
      expect(match.event.authorName).toBe("Ana Ruiz");
    }
  });

  it("no ofrece otra fecha de la misma serie", () => {
    const match = matchCatalogEvent(
      candidate(),
      [existing({ startsAt: "2026-12-18T10:00:00.000Z", endsAt: "2026-12-18T11:15:00.000Z" })],
      venueId,
    );
    expect(match.kind).toBe("none");
  });

  it("deja publicar si el horario o el título no coinciden", () => {
    expect(
      matchCatalogEvent(
        candidate({ startsAt: "2026-12-25T14:00:00.000Z", endsAt: "2026-12-25T15:00:00.000Z" }),
        [existing()],
        venueId,
      ).kind,
    ).toBe("none");
    expect(matchCatalogEvent(candidate({ title: "Taller de cerámica" }), [existing()], venueId).kind).toBe("none");
  });
});
