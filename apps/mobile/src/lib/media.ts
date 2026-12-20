import { config } from "./config";
import { getSupabase } from "./supabase";

const PUBLIC_PREFIX = () => `${config.supabaseUrl}/storage/v1/object/public/media/`;

export function mediaPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const prefix = PUBLIC_PREFIX();
  if (url.startsWith(prefix)) return url.slice(prefix.length);
  const marker = "/storage/v1/object/public/media/";
  const index = url.indexOf(marker);
  if (index >= 0) return url.slice(index + marker.length);
  return null;
}

export async function mediaSource(url: string | null | undefined) {
  if (!url) return null;
  const path = mediaPath(url);
  if (!path) return { uri: url };
  const supabase = getSupabase();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return {
    uri: `${config.supabaseUrl}/storage/v1/object/authenticated/media/${path}`,
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${session?.access_token ?? config.supabaseAnonKey}`,
    },
  };
}

export async function uploadEventImage(uri: string, mimeType: string, byteSize?: number) {
  if (byteSize && byteSize > 8 * 1024 * 1024) throw new Error("La imagen pesa más de 8 MB");
  const supabase = getSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Tenés que iniciar sesión");
  const extension = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
  const path = `${user.id}/events/${crypto.randomUUID()}.${extension}`;
  const bytes = await fetch(uri).then((response) => response.arrayBuffer());
  const { error } = await supabase.storage.from("media").upload(path, bytes, {
    contentType: mimeType || "image/jpeg",
    upsert: false,
  });
  if (error) throw new Error(error.message || "No se pudo subir la imagen");
  return `${config.supabaseUrl}/storage/v1/object/public/media/${path}`;
}
