import type { MetadataRoute } from "next";
import { anonymousReader } from "@/lib/profile-queries";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const db = anonymousReader();
  const [{ data: profiles }, { data: occurrences }, { data: venues }] = await Promise.all([
    db.from("profiles").select("slug,updated_at").eq("is_private", false).is("deleted_at", null).limit(5000),
    db.from("event_occurrences")
      .select("id,starts_at,event:events!inner(editorial_status,visibility,deleted_at)")
      .eq("cancelled", false)
      .gte("starts_at", new Date().toISOString())
      .eq("event.editorial_status", "published")
      .in("event.visibility", ["shared", "public"])
      .is("event.deleted_at", null)
      .order("starts_at")
      .limit(5000),
    db.from("venues").select("slug,updated_at").eq("kind", "place").not("slug", "is", null).limit(5000),
  ]);

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: base, lastModified: new Date(), changeFrequency: "daily", priority: 1 },
    { url: `${base}/explorar`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/como-funciona`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
  ];

  const profileRoutes: MetadataRoute.Sitemap = (profiles ?? []).map((p) => ({
    url: `${base}/a/${p.slug}`,
    lastModified: new Date(p.updated_at),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const venueRoutes: MetadataRoute.Sitemap = (venues ?? []).map((v) => ({
    url: `${base}/l/${v.slug}`,
    lastModified: new Date(v.updated_at),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const eventRoutes: MetadataRoute.Sitemap = (occurrences ?? []).map((o) => ({
    url: `${base}/e/${o.id}`,
    lastModified: new Date(o.starts_at),
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  return [...staticRoutes, ...profileRoutes, ...venueRoutes, ...eventRoutes];
}
