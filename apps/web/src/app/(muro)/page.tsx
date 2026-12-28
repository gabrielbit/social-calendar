import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { SocialBoard } from "@/components/social/SocialBoard";
import { wallPreview } from "@/lib/social";
import { getSocialData } from "@/lib/social-queries";
import { parseDay, parseRange } from "@/lib/view-url";

export const metadata = { title: "Lo último" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function HomePage({ searchParams }: Props) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : null);
  const { audience, events } = await getSocialData();
  const now = new Date();
  // Con filtros la lista ya es corta y el navegador la necesita completa.
  const filtered = parseRange(one("rango")) !== "todo" || parseDay(one("fecha")) ||
    one("persona") || one("lugar") || one("grupo");
  const preview = filtered ? null : wallPreview(events, now, DEFAULT_TIMEZONE);
  return (
    <SocialBoard
      audience={audience}
      events={preview?.events ?? events}
      total={preview?.total}
      now={now.toISOString()}
    />
  );
}
