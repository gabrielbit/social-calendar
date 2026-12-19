import { appOgImage, OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-card";
import { APP_NAME } from "@/lib/share-preview";

export const alt = APP_NAME;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const runtime = "nodejs";

export default function Image() {
  return appOgImage();
}
