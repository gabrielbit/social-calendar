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
};

const INCOMPLETE_IMAGE =
  "La imagen llegó incompleta o dañada. No la pegues en base64: usá una URL https, el archivo de ChatGPT o el enlace de subida.";

function isPrivateIp(ip: string) {
  if (ip === "127.0.0.1" || ip === "::1") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) return true;
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] !== undefined && parts[1] >= 16 && parts[1] <= 31) {
    return true;
  }
  return false;
}

function sniffMime(buffer: Buffer) {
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
  throw new Error("El archivo no es una imagen JPEG, PNG, WEBP o GIF");
}

function jpegComplete(buffer: Buffer) {
  if (buffer.length < 4) return false;
  for (let index = buffer.length - 2; index >= 2; index -= 1) {
    if (buffer[index] === 0xff && buffer[index + 1] === 0xd9) return true;
  }
  return false;
}

function pngComplete(buffer: Buffer) {
  let offset = 8;
  let sawIend = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const next = offset + 12 + length;
    if (next > buffer.length) return false;
    if (type === "IEND") {
      sawIend = length === 0 && next === buffer.length;
      break;
    }
    offset = next;
  }
  return sawIend;
}

function gifComplete(buffer: Buffer) {
  return buffer.length >= 14 && buffer[buffer.length - 1] === 0x3b;
}

function webpComplete(buffer: Buffer) {
  if (buffer.length < 16) return false;
  return buffer.readUInt32LE(4) + 8 === buffer.length;
}

export function assertCompleteImage(buffer: Buffer) {
  const mime = sniffMime(buffer);
  const complete =
    mime === "image/jpeg"
      ? jpegComplete(buffer)
      : mime === "image/png"
        ? pngComplete(buffer)
        : mime === "image/gif"
          ? gifComplete(buffer)
          : webpComplete(buffer);
  if (!complete) throw new Error(INCOMPLETE_IMAGE);
  return mime;
}

function decodeBase64Strict(imageBase64: string) {
  const withoutDataUrl = imageBase64.replace(/^data:[^;,]+(?:;[^;,]+)*;base64,/i, "");
  const cleaned = withoutDataUrl.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!cleaned) throw new Error("La imagen en base64 está vacía");
  if (cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error(INCOMPLETE_IMAGE);
  }
  const padded = cleaned + "=".repeat((4 - (cleaned.length % 4)) % 4);
  const buffer = Buffer.from(padded, "base64");
  const roundTrip = buffer.toString("base64").replace(/=+$/, "");
  if (roundTrip !== padded.replace(/=+$/, "")) throw new Error(INCOMPLETE_IMAGE);
  return buffer;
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

export function fileDownloadUrl(value: unknown): string | null {
  if (typeof value === "string" && /^https:\/\//i.test(value.trim())) return value.trim();
  if (!value || typeof value !== "object") return null;
  const downloadUrl = (value as { download_url?: unknown }).download_url;
  return typeof downloadUrl === "string" && downloadUrl.trim() ? downloadUrl.trim() : null;
}

export async function downloadEventImage(imageUrl: string) {
  const url = await assertSafeImageUrl(imageUrl);
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("No se pudo descargar la imagen");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_EVENT_IMAGE_BYTES) throw new Error("La imagen pesa más de 8 MB");
  return { buffer, mime: assertCompleteImage(buffer) };
}

export function decodeEventImage(imageBase64: string, _mimeType?: string | null) {
  if (/^https?:\/\//i.test(imageBase64.trim())) {
    throw new Error("Eso es una URL. Pasala en imageUrl, no en imageBase64.");
  }
  const buffer = decodeBase64Strict(imageBase64);
  if (buffer.length > MAX_EVENT_IMAGE_BYTES) throw new Error("La imagen pesa más de 8 MB");
  return { buffer, mime: assertCompleteImage(buffer) };
}

export function readEventImageBytes(buffer: Buffer) {
  if (!buffer.length) throw new Error("La imagen está vacía");
  if (buffer.length > MAX_EVENT_IMAGE_BYTES) throw new Error("La imagen pesa más de 8 MB");
  return { buffer, mime: assertCompleteImage(buffer) };
}

export async function uploadEventImage(userId: string, buffer: Buffer, mime: string) {
  const ext = MIME_EXT[mime] ?? "jpg";
  const path = `${userId}/events/${randomUUID()}.${ext}`;
  const db = createServiceClient();
  const bytes = Uint8Array.from(buffer);
  const { error } = await db.storage.from("media").upload(path, bytes, {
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
  input: {
    coverImageUrl?: string | null;
    imageUrl?: string | null;
    imageBase64?: string | null;
    imageMimeType?: string | null;
    uploadId?: string | null;
    image?: unknown;
  },
) {
  const fileUrl = fileDownloadUrl(input.image);
  if (fileUrl) {
    const downloaded = await downloadEventImage(fileUrl);
    return uploadEventImage(userId, downloaded.buffer, downloaded.mime);
  }
  if (input.uploadId) {
    const { coverImageUrlForUpload } = await import("./image-uploads.js");
    return coverImageUrlForUpload(userId, input.uploadId);
  }
  if (input.imageUrl) {
    const downloaded = await downloadEventImage(input.imageUrl);
    return uploadEventImage(userId, downloaded.buffer, downloaded.mime);
  }
  if (input.imageBase64) {
    const decoded = decodeEventImage(input.imageBase64, input.imageMimeType);
    return uploadEventImage(userId, decoded.buffer, decoded.mime);
  }
  return input.coverImageUrl ?? undefined;
}
