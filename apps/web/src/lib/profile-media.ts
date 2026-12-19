// Se conserva la URL original como identificador persistente. Para mostrarla
// usamos la sesión del navegador, nunca una URL firmada que sobreviva a la baja.
export function profileMediaUrl(url: string): string;
export function profileMediaUrl(url: string | null): string | null;
export function profileMediaUrl(url: string | null): string | null {
  if (!url) return url;
  const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")}/storage/v1/object/public/media/`;
  return url.startsWith(prefix) ? `/media/${url.slice(prefix.length)}` : url;
}
