import { getSocialData } from "@/lib/social-queries";

/** Lista completa del muro, para cuando los primeros planes no alcanzan. */
export async function GET() {
  const { events } = await getSocialData();
  return Response.json({ events }, { headers: { "Cache-Control": "private, no-store" } });
}
