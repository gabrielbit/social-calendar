import { parseMediaWidth } from "@/lib/profile-media";
import { resizeImage } from "@/lib/resize-image";
import { createClient } from "@/lib/supabase/server";

const SAFE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
};
const MISSING = { ...SAFE_HEADERS, "Cache-Control": "private, no-store" };
// Sólo guarda el navegador de quien ya pudo verla, nunca un CDN compartido.
// Una hora es el máximo que una imagen dada de baja puede seguir en ese navegador.
const FOUND = { ...SAFE_HEADERS, "Cache-Control": "private, max-age=3600" };

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (path.some((part) => !/^[\w-][\w.-]*$/.test(part))) {
    return new Response(null, { status: 404, headers: MISSING });
  }
  const db = await createClient();
  const { data, error } = await db.storage.from("media").download(path.join("/"));
  if (error || !data || !/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/i.test(data.type)) {
    return new Response(null, { status: 404, headers: MISSING });
  }
  const width = parseMediaWidth(new URL(request.url).searchParams.get("w"));
  if (width) {
    const small = await resizeImage(new Uint8Array(await data.arrayBuffer()), data.type, width);
    if (small) return new Response(small, { headers: { ...FOUND, "Content-Type": "image/webp" } });
  }
  return new Response(data, { headers: FOUND });
}
