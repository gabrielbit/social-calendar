export type SearchWhen = "upcoming" | "past";

export function buildSearchPath(params: {
  q?: string;
  when?: SearchWhen;
  timezone?: string;
}): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) search.set("q", q);
  if (params.when) search.set("when", params.when);
  search.set(
    "timezone",
    params.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Argentina/Buenos_Aires"),
  );
  const query = search.toString();
  return query ? `/search?${query}` : "/search";
}
