type PlaceDraft = { place?: string; online?: boolean };

/** Reenviar el nombre de un lugar crea una dirección suelta: solo se manda si cambió. */
export function locationPatch(
  draft: { place: string; online: boolean },
  original?: PlaceDraft,
): { locationLabel?: string | null } {
  const place = draft.place.trim();
  if (original && Boolean(original.online) === draft.online && (draft.online || (original.place ?? "").trim() === place)) {
    return {};
  }
  return { locationLabel: draft.online ? null : place };
}
