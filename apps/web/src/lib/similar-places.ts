type NamedPlace = { venueId: string; name: string; address: string | null };

const GENERIC = new Set([
  "bar", "bs", "buenos", "aires", "caba", "centro", "ciudad", "club", "cultural", "de", "del", "el", "espacio",
  "la", "las", "los", "sala", "teatro", "y",
]);

function plain(value: string | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameKey(name: string): string {
  const words = plain(name).split(" ");
  return words.filter((word) => !GENERIC.has(word)).join(" ") || words.join(" ");
}

/** Calle y altura: «Sarmiento 3131, CABA» y «Sarmiento 3131» son la misma. */
function streetKey(address: string | null): string | null {
  return plain(address).match(/^(?:av |avenida )?([a-z][a-z0-9 ]*? \d{2,5})\b/)?.[1] ?? null;
}

/** Orienta al admin: comparte nombre o calle y altura con otra ficha. No une nada solo. */
export function similarPlaces<T extends NamedPlace>(places: T[]): Map<string, T> {
  const found = new Map<string, T>();
  const seen = new Map<string, T>();
  for (const place of places) {
    const street = streetKey(place.address);
    const keys = [`n:${nameKey(place.name)}`, ...(street ? [`s:${street}`] : [])];
    const twin = keys.map((key) => seen.get(key)).find(Boolean);
    if (twin) {
      found.set(place.venueId, twin);
      if (!found.has(twin.venueId)) found.set(twin.venueId, place);
    }
    for (const key of keys) if (!seen.has(key)) seen.set(key, place);
  }
  return found;
}
