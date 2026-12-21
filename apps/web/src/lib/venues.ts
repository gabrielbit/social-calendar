import { clientApiGet, clientApiPost } from "@/lib/api-client";

export type VenueSummary = {
  id: string;
  kind: "place" | "address" | string;
  slug: string | null;
  name: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  avatarUrl: string | null;
  websiteUrl: string | null;
  googlePlaceId: string | null;
};

export type CreateVenuePayload = {
  name: string;
  kind?: "place" | "address";
  address?: string | null;
  avatarUrl?: string | null;
  websiteUrl?: string | null;
  googlePlaceId?: string | null;
};

export function venueDisplayName(label: string): string {
  const first = label.split(",")[0]?.trim();
  return first || label.trim();
}

export function venueSubtitle(venue: Pick<VenueSummary, "address" | "zone" | "city">): string {
  return [venue.address, venue.zone, venue.city].filter(Boolean).join(" · ");
}

export async function searchAppVenues(opts: {
  q?: string;
  googlePlaceId?: string;
  limit?: number;
}): Promise<VenueSummary[]> {
  const params = new URLSearchParams();
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.googlePlaceId?.trim()) params.set("googlePlaceId", opts.googlePlaceId.trim());
  if (opts.limit) params.set("limit", String(opts.limit));
  if ([...params.keys()].length === 0) return [];
  const { venues } = await clientApiGet<{ venues: VenueSummary[] }>(
    `/venues/search?${params.toString()}`,
  );
  return venues ?? [];
}

export async function createAppVenue(
  payload: CreateVenuePayload,
): Promise<{ venue: VenueSummary; created: boolean }> {
  return clientApiPost<{ venue: VenueSummary; created: boolean }>("/venues", {
    kind: "place",
    ...payload,
  });
}
