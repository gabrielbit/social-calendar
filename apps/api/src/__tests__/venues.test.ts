import { describe, expect, it } from "vitest";
import { CreateVenueSchema } from "@agenda/domain";
import { toVenueDto, type VenueRow } from "../lib/mappers.js";
import {
  canAssignVenue,
  canViewVenue,
  escapeIlike,
  labelMatchesVenue,
  venueProfileColumns,
  venueSlugBase,
} from "../services/venues.js";
import { areaFromComponents } from "../services/places.js";
import { claimBlocker } from "../services/venue-claims.js";

const owner = "a0100000-0000-4000-8000-000000000001";
const other = "a0100000-0000-4000-8000-000000000002";

function row(partial: Partial<VenueRow>): VenueRow {
  return {
    id: "b0100000-0000-4000-8000-000000000001",
    kind: "place",
    slug: "bebop-club",
    name: "Bebop Club",
    address: "Moreno 364",
    city: "CABA",
    zone: "San Telmo",
    country: "AR",
    avatar_url: null,
    cover_url: null,
    bio: null,
    website_url: null,
    google_place_id: "google-bebop",
    created_by: owner,
    owner_id: owner,
    ...partial,
  };
}

describe("lugares", () => {
  it("genera el slug desde el nombre, sin acentos y con mínimo válido", () => {
    expect(venueSlugBase("Bebop Club")).toBe("bebop-club");
    expect(venueSlugBase("Ciudad Cultural Konex")).toBe("ciudad-cultural-konex");
    expect(venueSlugBase("Kónex")).toBe("konex");
    expect(venueSlugBase("A")).toBe("lugar");
    expect(venueSlugBase("  ---  ")).toBe("lugar");
  });

  it("un lugar público se ve y se asigna siempre; una dirección, solo su dueño", () => {
    const place = row({});
    expect(canViewVenue(place, null)).toBe(true);
    expect(canViewVenue(place, other)).toBe(true);
    expect(canAssignVenue(place, [other])).toBe(true);

    const address = row({ kind: "address", slug: null });
    expect(canViewVenue(address, null)).toBe(false);
    expect(canViewVenue(address, other)).toBe(false);
    expect(canViewVenue(address, owner)).toBe(true);
    expect(canAssignVenue(address, [owner])).toBe(true);
    expect(canAssignVenue(address, [other])).toBe(false);
    // Publicar en nombre de otro perfil (publisher) vale si la dirección es suya.
    expect(canAssignVenue(address, [other, owner])).toBe(true);
  });

  it("el dueño vigente manda sobre quien lo cargó", () => {
    const claimed = row({ owner_id: other });
    expect(canViewVenue(row({ kind: "address", slug: null, owner_id: other }), other)).toBe(true);
    expect(canAssignVenue(claimed, [other])).toBe(true);
    expect(toVenueDto(claimed, { viewerId: other }).isOwner).toBe(true);
    expect(toVenueDto(claimed, { viewerId: owner }).isOwner).toBe(false);
  });

  it("escapa los comodines de ILIKE al buscar", () => {
    expect(escapeIlike("100%_\\")).toBe("100\\%\\_\\\\");
  });

  it("la ficha histórica sin kind se trata como dirección", () => {
    const legacy = row({ kind: null, slug: null });
    expect(toVenueDto(legacy).kind).toBe("address");
    expect(canViewVenue(legacy, other)).toBe(false);
  });

  it("el alta por defecto crea un lugar y exige slug válido si viene uno", () => {
    expect(CreateVenueSchema.parse({ name: "Bebop Club" }).kind).toBe("place");
    expect(() =>
      CreateVenueSchema.parse({ name: "Bebop Club", slug: "No Válido!" }),
    ).toThrow();
  });

  it("si el dueño verificado se va, la edición no vuelve a quien lo cargó", () => {
    const orphan = row({ owner_id: null, verified_at: "2026-12-24T12:00:00Z" });
    expect(toVenueDto(orphan, { viewerId: owner })).toMatchObject({ isOwner: false, verified: false });
    expect(toVenueDto(row({ owner_id: null }), { viewerId: owner }).isOwner).toBe(true);
  });

  it("normaliza redes y contacto, y solo toca las columnas que llegaron", () => {
    expect(
      venueProfileColumns({
        venueType: "sala-de-musica",
        instagram: "https://www.instagram.com/bebopclub/",
        whatsapp: "11 2345-6789",
        email: " Hola@Bebop.com ",
      }),
    ).toEqual({
      venue_type: "sala-de-musica",
      instagram_handle: "bebopclub",
      whatsapp_phone: "5491123456789",
      contact_email: "hola@bebop.com",
    });
    expect(venueProfileColumns({})).toEqual({});
    expect(venueProfileColumns({ instagram: "", whatsapp: null })).toEqual({
      instagram_handle: null,
      whatsapp_phone: null,
    });
    expect(() => venueProfileColumns({ email: "no-es-un-email" })).toThrow(/email del lugar/);
  });

  it("reconoce el lugar cuando la app móvil devuelve su nombre como texto", () => {
    const place = row({});
    expect(labelMatchesVenue(place, "Bebop Club ")).toBe(true);
    expect(labelMatchesVenue(place, "Moreno 364")).toBe(true);
    expect(labelMatchesVenue(place, "Otro bar")).toBe(false);
    expect(labelMatchesVenue(row({ address: null }), "")).toBe(false);
  });

  it("toma barrio y ciudad de la ficha de Google", () => {
    expect(
      areaFromComponents([
        { longText: "1658", types: ["street_number"] },
        { longText: "Palermo", types: ["sublocality_level_1", "sublocality", "political"] },
        { longText: "Buenos Aires", types: ["locality", "political"] },
      ]),
    ).toEqual({ city: "Buenos Aires", zone: "Palermo" });
    expect(areaFromComponents([])).toEqual({ city: null, zone: null });
  });

  it("solo frena el reclamo cuando ya hay un dueño verificado", () => {
    expect(claimBlocker(row({}), owner)).toBeNull();
    expect(claimBlocker(row({}), other)).toBeNull();
    const verified = row({ verified_at: "2026-12-24T12:00:00Z" });
    expect(claimBlocker(verified, other)).toMatch(/dueño verificado/);
    expect(claimBlocker(verified, owner)).toMatch(/a tu nombre/);
  });
});
