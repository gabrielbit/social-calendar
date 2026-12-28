import sharp from "sharp";
import type { MediaWidth } from "@/lib/profile-media";

const RESIZABLE = /^image\/(jpeg|png|webp|avif)$/i;

/** Devuelve null si conviene servir el original: GIF animado, HEIC, archivo roto o que no achica. */
export async function resizeImage(
  original: Uint8Array,
  type: string,
  width: MediaWidth,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!RESIZABLE.test(type)) return null;
  try {
    const small = await sharp(original, { limitInputPixels: 60_000_000, failOn: "error" })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return small.byteLength < original.byteLength ? new Uint8Array(small) : null;
  } catch {
    return null;
  }
}
