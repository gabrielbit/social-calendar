import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { randomUUID } from "node:crypto";
import { createServiceClient } from "../lib/supabase.js";
import { env } from "../config.js";

export const MAX_EVENT_IMAGE_BYTES = 8 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};

function isPrivateIp(ip: string) {
  if (ip === "127.0.0.1" || ip === "::1") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) return true;
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] !== undefined && parts[1] >= 16 && parts[1] <= 31) {
    return true;
  }
  return false;
}

function sniffMime(buffer: Buffer, declared?: string | null) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer.length >= 6 && buffer.subarray(0, 6).toString("ascii") === "GIF87a") return "image/gif";
  if (buffer.length >= 6 && buffer.subarray(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (declared && MIME_EXT[declared]) return declared;
  throw new Error("El archivo no es una imagen JPEG, PNG, WEBP o GIF");
}

async function assertSafeImageUrl(raw: string) {
  const url = new URL(raw);
  const localHttp =
    url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !localHttp) {
    throw new Error("La imagen tiene que ser una URL https");
  }
  if (localHttp) return url;
  const hostname = url.hostname;
  if (isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error("No se puede descargar una imagen desde esa dirección");
  }
  const resolved = await lookup(hostname);
  if (isPrivateIp(resolved.address)) {
    throw new Error("No se puede descargar una imagen desde esa dirección");
  }
  return url;
}

export async function downloadEventImage(imageUrl: string) {
  const url = await assertSafeImageUrl(imageUrl);
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("No se pudo descargar la imagen");
  const declared = response.headers.get("content-type")?.split(";")[0]?.trim() ?? null;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_EVENT_IMAGE_BYTES) throw new Error("La imagen pesa más de 8 MB");
  return { buffer, mime: sniffMime(buffer, declared) };
}

export function decodeEventImage(imageBase64: string, mimeType?: string | null) {
  const cleaned = imageBase64.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  const buffer = Buffer.from(cleaned, "base64");
  if (!buffer.length) throw new Error("La imagen en base64 está vacía");
  if (buffer.length > MAX_EVENT_IMAGE_BYTES) throw new Error("La imagen pesa más de 8 MB");
  return { buffer, mime: sniffMime(buffer, mimeType) };
}

export async function uploadEventImage(userId: string, buffer: Buffer, mime: string) {
  const ext = MIME_EXT[mime] ?? "jpg";
  const path = `${userId}/events/${randomUUID()}.${ext}`;
  const db = createServiceClient();
  const { error } = await db.storage.from("media").upload(path, buffer, {
    contentType: mime,
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw new Error(error.message || "No se pudo subir la imagen");
  const { data } = db.storage.from("media").getPublicUrl(path);
  return data.publicUrl || `${env.SUPABASE_URL}/storage/v1/object/public/media/${path}`;
}

export async function resolveCoverImage(
  userId: string,
  input: { coverImageUrl?: string | null; imageUrl?: string | null; imageBase64?: string | null; imageMimeType?: string | null },
) {
  if (input.imageBase64) {
    const decoded = decodeEventImage(input.imageBase64, input.imageMimeType);
    return uploadEventImage(userId, decoded.buffer, decoded.mime);
  }
  if (input.imageUrl) {
    const downloaded = await downloadEventImage(input.imageUrl);
    return uploadEventImage(userId, downloaded.buffer, downloaded.mime);
  }
  return input.coverImageUrl ?? undefined;
}
