import { decodeEventImage } from "../mcp/media.js";
import { createServiceClient } from "../lib/supabase.js";

const MARKER = "/storage/v1/object/public/media/";
/** Claude acepta 5 MB en base64, que son unos 3,7 MB de archivo. */
const MAX_BYTES = 3_700_000;
const READABLE = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ReadableMime = (typeof READABLE)[number];

/** El path dentro del bucket, solo si la imagen la subió esta persona. */
export function ownMediaPath(url: string, userId: string): string | null {
  const at = url.indexOf(MARKER);
  if (at < 0) return null;
  const path = decodeURIComponent(url.slice(at + MARKER.length).split(/[?#]/)[0] ?? "");
  return path.startsWith(`${userId}/`) && !path.includes("..") ? path : null;
}

/** El bucket es privado: se lee con service role, después de validar que sea propia. */
export async function readOwnImage(url: string, userId: string) {
  const path = ownMediaPath(url, userId);
  if (!path) throw new Error("La imagen no es tuya");
  const { data, error } = await createServiceClient().storage.from("media").download(path);
  if (error || !data) throw new Error("No se pudo leer la imagen");
  const buffer = Buffer.from(await data.arrayBuffer());
  if (buffer.length > MAX_BYTES) throw new Error("La imagen es muy pesada");
  const { mime } = decodeEventImage(buffer.toString("base64"), data.type);
  if (!READABLE.includes(mime as ReadableMime)) throw new Error("Usá una imagen JPEG, PNG, WEBP o GIF");
  return {
    type: "image" as const,
    source: { type: "base64" as const, media_type: mime as ReadableMime, data: buffer.toString("base64") },
  };
}
