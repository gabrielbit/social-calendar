import { describe, expect, it } from "vitest";
import { CreateVenueSchema } from "@agenda/domain";
import { toVenueDto, type VenueRow } from "../lib/mappers.js";
import {
  canAssignVenue,
  canViewVenue,
  escapeIlike,
  venueSlugBase,
} from "../services/venues.js";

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
});
