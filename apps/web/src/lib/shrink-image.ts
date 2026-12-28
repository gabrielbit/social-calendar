/** El asistente lee imágenes de hasta 3,7 MB en estos formatos. */
const MAX_BYTES = 3_500_000;
const MAX_SIDE = 2000;
const READABLE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** Achica la foto del celular antes de subirla. Si ya sirve, la deja como está. */
export async function shrinkImage(file: File): Promise<File> {
  if (READABLE.has(file.type) && file.size <= MAX_BYTES) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("No pude abrir esa imagen. Probá con un JPG o un PNG.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob || blob.size > MAX_BYTES) throw new Error("La imagen es muy pesada");
  return new File([blob], "imagen.jpg", { type: "image/jpeg" });
}
