import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-card";
import { renderEventShareImage } from "@/lib/share-queries";
import { APP_NAME } from "@/lib/share-preview";

export const alt = APP_NAME;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const runtime = "nodejs";

type Props = { params: Promise<{ agendaSlug: string; occurrenceId: string }> };

export default async function Image({ params }: Props) {
  const { occurrenceId } = await params;
  return renderEventShareImage(occurrenceId);
}
