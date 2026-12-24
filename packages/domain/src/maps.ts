export type MapPlace = {
  name?: string | null;
  address?: string | null;
  zone?: string | null;
  city?: string | null;
  googlePlaceId?: string | null;
};

export function buildGoogleMapsUrl(query: string, googlePlaceId?: string | null): string | null {
  const q = query.trim();
  if (!q) return null;
  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  return googlePlaceId ? `${url}&query_place_id=${encodeURIComponent(googlePlaceId)}` : url;
}

const clean = (value: string | null | undefined) => value?.trim() || null;
const includes = (text: string, part: string) =>
  text.toLocaleLowerCase("es").includes(part.toLocaleLowerCase("es"));

function join(parts: Array<string | null>): string {
  return parts.reduce<string>((text, part) => {
    if (!part || includes(text, part)) return text;
    return text ? `${text}, ${part}` : part;
  }, "");
}

/** Dirección para navegar. Sin dirección cargada, se busca por el nombre. */
export function mapAddress(place: MapPlace): string {
  return join([clean(place.address) ?? clean(place.name), clean(place.zone), clean(place.city)]);
}

/** El nombre ayuda a Google a encontrar la ficha, salvo que ya sea la dirección. */
export function mapQuery(place: MapPlace): string {
  const address = mapAddress(place);
  const name = clean(place.name);
  return name && !includes(address, name) ? `${name}, ${address}` : address;
}

export type MapLinks = {
  google: string;
  waze: string;
  apple: string;
  /** Android abre con esto el selector de apps instaladas. */
  geo: string;
  address: string;
};

export function buildMapLinks(place: MapPlace): MapLinks | null {
  const address = mapAddress(place);
  const google = buildGoogleMapsUrl(mapQuery(place), clean(place.googlePlaceId));
  if (!google) return null;
  const encoded = encodeURIComponent(address);
  return {
    google,
    waze: `https://waze.com/ul?q=${encoded}&navigate=yes`,
    apple: `https://maps.apple.com/?daddr=${encoded}`,
    geo: `geo:0,0?q=${encoded}`,
    address,
  };
}
