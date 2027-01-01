import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "../sanitize.js";
import {
  expandRrule,
  occurrenceSlot,
  recurrenceLabel,
  remainingSeriesRrule,
  resolveBirthdayDate,
  isLeapYear,
  recurrenceIncludesInstant,
  sameRecurrence,
  seriesSlotsBefore,
  truncateRruleBefore,
} from "../recurrence.js";
import { buildGoogleCalendarUrl, buildIcs, buildWhatsAppShareUrl } from "../calendar-links.js";
import {
  buildInstagramProfileUrl,
  buildMailtoUrl,
  buildWhatsAppMessageUrl,
  hasPublicContact,
  normalizeContactEmail,
  normalizeInstagramHandle,
  normalizeWhatsAppPhone,
  resolveContactDisplay,
} from "../contact.js";
import { isAutoProfileSlug, profileSlugFromHandle, suggestedProfileSlug } from "../profile.js";
import { buildGoogleMapsUrl, buildMapLinks, mapQuery } from "../maps.js";
import { venueTypeLabel } from "../schemas.js";
import { parseIcs, parseFlyerText } from "../ingest.js";

describe("sanitizeHtml", () => {
  it("strips scripts and event handlers", () => {
    const out = sanitizeHtml(`<p onclick="alert(1)">Hola</p><script>evil()</script><a href="javascript:alert(1)">x</a>`);
    expect(out).toContain("<p>Hola</p>");
    expect(out).not.toContain("script");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("javascript:");
  });

  it("keeps safe links", () => {
    const out = sanitizeHtml(`<a href="https://example.com">ok</a>`);
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer"');
  });
});

describe("recurrence", () => {
  it("expands weekly rrule", () => {
    const startsAt = new Date("2026-09-21T15:00:00Z");
    const endsAt = new Date("2026-09-21T16:00:00Z");
    const horizonEnd = new Date("2026-10-20T00:00:00Z");
    const occ = expandRrule({
      startsAt,
      endsAt,
      rrule: "FREQ=WEEKLY;INTERVAL=1",
      horizonEnd,
    });
    expect(occ.length).toBeGreaterThanOrEqual(4);
    expect(occ[0]!.startsAt.toISOString()).toBe(startsAt.toISOString());
  });

  it("stops a series by count or end date", () => {
    const startsAt = new Date("2026-09-21T15:00:00Z");
    const endsAt = new Date("2026-09-21T16:00:00Z");
    const horizonEnd = new Date("2026-12-01T00:00:00Z");
    expect(
      expandRrule({ startsAt, endsAt, rrule: "FREQ=WEEKLY;COUNT=3", horizonEnd }).map((row) =>
        row.startsAt.toISOString(),
      ),
    ).toEqual(["2026-09-21T15:00:00.000Z", "2026-09-28T15:00:00.000Z", "2026-10-05T15:00:00.000Z"]);
    expect(
      expandRrule({ startsAt, endsAt, rrule: "FREQ=WEEKLY;UNTIL=20261005", horizonEnd }),
    ).toHaveLength(3);
  });

  it("labels simple recurrence rules", () => {
    expect(recurrenceLabel("FREQ=WEEKLY")).toBe("Cada semana");
    expect(recurrenceLabel("FREQ=WEEKLY;INTERVAL=2")).toBe("Cada 2 semanas");
    expect(recurrenceLabel("FREQ=WEEKLY;BYDAY=MO")).toBe("Todos los lunes");
    expect(recurrenceLabel("FREQ=WEEKLY;BYDAY=TU,TH")).toBe("Todos los martes y jueves");
    expect(recurrenceLabel("FREQ=WEEKLY;BYDAY=TH", "lunes")).toBe("Todos los lunes");
    expect(recurrenceLabel("FREQ=WEEKLY", "viernes")).toBe("Todos los viernes");
    expect(recurrenceLabel("FREQ=DAILY")).toBe("Todos los días");
    expect(recurrenceLabel("FREQ=WEEKLY;COUNT=8")).toBe("Cada semana · 8 fechas");
    expect(recurrenceLabel("FREQ=WEEKLY;UNTIL=20261226T235959Z")).toBe("Cada semana · hasta el 26 de diciembre de 2026");
    expect(recurrenceLabel("FREQ=WEEKLY;BYDAY=TU;UNTIL=20271223T025959Z", "martes")).toBe(
      "Todos los martes · hasta el 22 de diciembre de 2027",
    );
    expect(recurrenceLabel(null)).toBeNull();
  });

  it("corta la serie antes de una fecha y deja el resto", () => {
    const slot = new Date("2026-10-05T15:00:00Z");
    expect(truncateRruleBefore("FREQ=WEEKLY;COUNT=8", slot)).toBe("FREQ=WEEKLY;UNTIL=20261005T145959Z");
    expect(remainingSeriesRrule("FREQ=WEEKLY;COUNT=8", 6)).toBe("FREQ=WEEKLY;COUNT=6");
    expect(remainingSeriesRrule("FREQ=WEEKLY;UNTIL=20261226T235959Z", null)).toBe(
      "FREQ=WEEKLY;UNTIL=20261226T235959Z",
    );
    expect(
      seriesSlotsBefore(
        new Date("2026-09-21T15:00:00Z"),
        new Date("2026-09-21T16:00:00Z"),
        "FREQ=WEEKLY;COUNT=8",
        slot,
        new Date("2026-12-01T00:00:00Z"),
      ),
    ).toBe(2);
    expect(occurrenceSlot({ starts_at: "a", original_starts_at: "b", series_starts_at: "c" })).toBe("c");
  });

  it("reconoce la misma repetición aunque cambie el formato del cierre", () => {
    expect(
      sameRecurrence(
        "FREQ=WEEKLY;UNTIL=20271223T025959Z",
        "FREQ=WEEKLY;UNTIL=20271222",
        "America/Argentina/Buenos_Aires",
      ),
    ).toBe(true);
    expect(
      sameRecurrence(
        "FREQ=WEEKLY;UNTIL=20271223T025959Z",
        "FREQ=WEEKLY;UNTIL=20261223T025959Z",
        "America/Argentina/Buenos_Aires",
      ),
    ).toBe(false);
  });

  it("una fecha de cierre anterior deja afuera la ocurrencia posterior", () => {
    const slot = new Date("2027-01-05T13:30:00.000Z");
    expect(recurrenceIncludesInstant("FREQ=WEEKLY;UNTIL=20271223T025959Z", slot)).toBe(true);
    expect(recurrenceIncludesInstant("FREQ=WEEKLY;UNTIL=20261223T025959Z", slot)).toBe(false);
    expect(recurrenceIncludesInstant("FREQ=WEEKLY", slot)).toBe(true);
  });

  it("resolves feb 29 on non-leap years", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(resolveBirthdayDate(2025, 2, 29).getUTCDate()).toBe(28);
    expect(resolveBirthdayDate(2024, 2, 29).getUTCDate()).toBe(29);
  });
});

describe("calendar links", () => {
  const event = {
    title: "Yoga en el parque",
    startsAt: new Date("2026-09-21T15:00:00Z"),
    endsAt: new Date("2026-09-21T16:00:00Z"),
    description: "Traer mat",
    location: "Palermo",
    timezone: "America/Argentina/Buenos_Aires",
    url: "https://agenda.example/e/1",
  };

  it("builds google url", () => {
    const url = buildGoogleCalendarUrl(event);
    expect(url).toContain("calendar.google.com");
    expect(url).toContain("action=TEMPLATE");
    expect(url).toContain("Yoga");
  });

  it("builds ics", () => {
    const ics = buildIcs(event, "occ-1@agenda");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("SUMMARY:Yoga en el parque");
  });

  it("builds whatsapp share", () => {
    const url = buildWhatsAppShareUrl({
      name: "Yoga",
      dateLabel: "21 sep",
      timeLabel: "12:00",
      url: "https://agenda.example/e/1",
    });
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
  });
});

describe("contact channels", () => {
  it("normalizes instagram handles and urls", () => {
    expect(normalizeInstagramHandle("@ana.yoga")).toBe("ana.yoga");
    expect(normalizeInstagramHandle("https://instagram.com/ana.yoga/")).toBe("ana.yoga");
    expect(normalizeInstagramHandle("no spaces")).toBeNull();
  });

  it("normalizes argentine whatsapp numbers", () => {
    expect(normalizeWhatsAppPhone("11 2345-6789")).toBe("5491123456789");
    expect(normalizeWhatsAppPhone("+54 9 11 2345-6789")).toBe("5491123456789");
    expect(normalizeWhatsAppPhone("abc")).toBeNull();
  });

  it("builds contact urls", () => {
    expect(buildInstagramProfileUrl("ana.yoga")).toBe("https://instagram.com/ana.yoga");
    expect(buildWhatsAppMessageUrl("5491123456789", "Hola")).toContain("wa.me/5491123456789");
    expect(buildMailtoUrl("ana@example.com", "Evento")).toContain("mailto:ana@example.com");
    expect(normalizeContactEmail(" Ana@Example.com ")).toBe("ana@example.com");
    expect(hasPublicContact({ allowContact: false, instagram: "x", whatsapp: null, email: null })).toBe(false);
    expect(hasPublicContact({ allowContact: true, instagram: "x", whatsapp: null, email: null })).toBe(true);
  });

  it("builds a profile username from instagram or a display name", () => {
    expect(isAutoProfileSlug("persona-5be4746c4333")).toBe(true);
    expect(isAutoProfileSlug("gm")).toBe(false);
    expect(profileSlugFromHandle("@Ana.Yoga")).toBe("ana-yoga");
    expect(profileSlugFromHandle("https://instagram.com/ana.yoga/")).toBe("ana-yoga");
    expect(suggestedProfileSlug({ instagram: "@gabi.marin", displayName: "Gabi Marin" })).toBe("gabi-marin");
    expect(suggestedProfileSlug({ displayName: "Gabi Marin", currentSlug: "persona-5be4746c4333" })).toBe("gabi-marin");
    expect(suggestedProfileSlug({ instagram: "@gabi.marin", currentSlug: "gabi-comunidad" })).toBe("gabi-comunidad");
  });

  it("never mixes event contact with organizer contact", () => {
    const organizer = {
      allowContact: true,
      instagram: "promotora",
      whatsapp: "5491123456789",
      email: "promotora@example.com",
    };

    const partialEvent = {
      allowContact: true,
      instagram: "banda",
      whatsapp: null,
      email: null,
    };
    expect(resolveContactDisplay(partialEvent, organizer)).toEqual({
      channels: partialEvent,
      source: "event",
    });

    const emptyEvent = { allowContact: true, instagram: null, whatsapp: null, email: null };
    expect(resolveContactDisplay(emptyEvent, organizer)).toEqual({
      channels: organizer,
      source: "organizer",
    });

    const optedOut = { allowContact: false, instagram: null, whatsapp: null, email: null };
    expect(resolveContactDisplay(optedOut, organizer)).toBeNull();
    expect(resolveContactDisplay(emptyEvent, null)).toBeNull();
  });
});

describe("maps", () => {
  it("builds a google maps search url", () => {
    expect(buildGoogleMapsUrl("Niceto Vega 5510, Palermo")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Niceto%20Vega%205510%2C%20Palermo",
    );
    expect(buildGoogleMapsUrl("   ")).toBeNull();
  });
});

describe("ingest", () => {
  it("parses ics events", () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:1@test
SUMMARY:Milonga
DTSTART:20260921T220000Z
DTEND:20260922T020000Z
LOCATION:San Telmo
END:VEVENT
END:VCALENDAR`;
    const events = parseIcs(ics);
    expect(events).toHaveLength(1);
    expect(events[0]!.title).toBe("Milonga");
    expect(events[0]!.location).toBe("San Telmo");
  });

  it("parses flyer text hints", () => {
    const draft = parseFlyerText(`Clase de Yoga\nSábado 20/09/2026 en Palermo\nEntradas https://passline.com/x\n#yoga`);
    expect(draft.title).toContain("Yoga");
    expect(draft.tagHints).toContain("yoga");
    expect(draft.ticketsUrl).toContain("passline");
  });
});

describe("cómo llegar", () => {
  const bebop = { name: "Bebop Club", address: "Uriarte 1658", zone: "Palermo", city: "Buenos Aires" };

  it("suma el nombre a la búsqueda y manda solo la dirección a Waze y Apple", () => {
    expect(mapQuery(bebop)).toBe("Bebop Club, Uriarte 1658, Palermo, Buenos Aires");
    const links = buildMapLinks({ ...bebop, googlePlaceId: "ChIJ/1" });
    expect(links?.google).toContain("&query_place_id=ChIJ%2F1");
    expect(links?.waze).toBe(
      "https://waze.com/ul?q=Uriarte%201658%2C%20Palermo%2C%20Buenos%20Aires&navigate=yes",
    );
    expect(links?.apple).toContain("daddr=Uriarte%201658");
    expect(links?.geo).toMatch(/^geo:0,0\?q=Uriarte/);
  });

  it("no repite partes ni inventa una dirección", () => {
    expect(mapQuery({ name: "Guevara 326", address: "Guevara 326, Chacarita", zone: "Chacarita" })).toBe(
      "Guevara 326, Chacarita",
    );
    expect(mapQuery({ name: "Konex" })).toBe("Konex");
    expect(buildMapLinks({ name: " ", address: null })).toBeNull();
  });

  it("no muestra tipos desconocidos ni «Otro»", () => {
    expect(venueTypeLabel("teatro")).toBe("Teatro");
    expect(venueTypeLabel("otro")).toBeNull();
    expect(venueTypeLabel("toString")).toBeNull();
  });
});
