/** Anchos que sabe servir /media. Con una lista fija nadie puede pedir miles de variantes. */
export const MEDIA_WIDTHS = [160, 480, 1280] as const;
export type MediaWidth = (typeof MEDIA_WIDTHS)[number];

export function parseMediaWidth(value: string | null): MediaWidth | null {
  return MEDIA_WIDTHS.find((width) => String(width) === value) ?? null;
}

/** Pide una versión reducida. Las URLs externas quedan como están. */
export function mediaAtWidth(src: string, width: MediaWidth): string {
  return src.startsWith("/media/") ? `${src.split("?")[0]}?w=${width}` : src;
}

// Se conserva la URL original como identificador persistente. Para mostrarla
// usamos la sesión del navegador, nunca una URL firmada que sobreviva a la baja.
export function profileMediaUrl(url: string, width?: MediaWidth): string;
export function profileMediaUrl(url: string | null, width?: MediaWidth): string | null;
export function profileMediaUrl(url: string | null, width?: MediaWidth): string | null {
  if (!url) return url;
  const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")}/storage/v1/object/public/media/`;
  if (!url.startsWith(prefix)) return url;
  const src = `/media/${url.slice(prefix.length)}`;
  return width ? mediaAtWidth(src, width) : src;
}
